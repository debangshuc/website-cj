"""BE-INV-01 stock API tests: roles, redaction, validation, ledger and activity.

Runs against the in-memory repositories in `inventory_support`; no database or network.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from tests.auth_support import (
    JWKS_URL,
    OWNER_ID,
    STAFF_ID,
    FakeJwks,
    FakeProfileRepository,
    LocalKey,
    generate_rsa_key,
    make_token,
    owner_profile,
    staff_profile,
)
from tests.catalog_support import FakeProductRepository, FakeSession, make_product
from tests.inventory_support import FakeInventoryRepository

from app.core.auth import CurrentUser, JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.inventory.models import (
    AdjustmentReason,
    MovementInsert,
    MovementType,
    SaleMovementLine,
)
from app.modules.inventory.service import InventoryService


@dataclass
class InventoryState:
    products: FakeProductRepository
    inventory: FakeInventoryRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def inventory_key() -> LocalKey:
    return generate_rsa_key("inventory-key")


@pytest.fixture
def inventory_state() -> InventoryState:
    products = FakeProductRepository()
    return InventoryState(
        products=products,
        inventory=FakeInventoryRepository(products),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def inventory_app(inventory_key: LocalKey, inventory_state: InventoryState) -> FastAPI:
    settings = Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
    )
    application = create_app(settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=FakeJwks(inventory_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: inventory_state.session
    application.dependency_overrides[get_inventory_repository] = lambda: inventory_state.inventory
    application.dependency_overrides[get_profile_repository] = lambda: inventory_state.profiles
    return application


@pytest.fixture
async def client(inventory_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=inventory_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(state: InventoryState) -> dict[str, ProductRecord]:
    tote = make_product(
        name="Chibi Tote Bag",
        sku="SKU-000003",
        stock_quantity=10,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    archived = make_product(
        name="Retired Tee",
        sku="SKU-000006",
        stock_quantity=0,
        is_active=False,
    )
    state.products.products[tote.id] = tote
    state.products.products[archived.id] = archived
    return {"tote": tote, "archived": archived}


async def _add_movement(
    state: InventoryState,
    product: ProductRecord,
    *,
    movement_type: MovementType = "stock_in",
    quantity_delta: int = 5,
    balance_after: int = 15,
    unit_cost_paise: int | None = 18_000,
    reason: AdjustmentReason | None = None,
    note: str | None = None,
    actor_id: UUID = OWNER_ID,
    actor_name: str = "Retro Chibi Owner",
) -> None:
    await state.inventory.insert_movement(
        MovementInsert(
            product_id=product.id,
            movement_type=movement_type,
            quantity_delta=quantity_delta,
            balance_after=balance_after,
            unit_cost_paise=unit_cost_paise,
            reason=reason,
            note=note,
            sale_id=None,
            actor_id=actor_id,
            actor_name=actor_name,
        )
    )


# ---------------------------------------------------------------------------
# Stock-in
# ---------------------------------------------------------------------------


def _stock_in_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "quantity": 5,
        "unit_cost_paise": 18_500,
        "note": "Invoice 2026-114",
    }
    payload.update(overrides)
    return payload


async def test_owner_stock_in_updates_stock_cost_movement_and_activity(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/stock-in",
        json=_stock_in_payload(),
        headers=_auth(inventory_key),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["product"]["stock_quantity"] == 15
    assert body["product"]["purchase_price_paise"] == 18_500
    movement = body["movement"]
    assert movement["movement_type"] == "stock_in"
    assert movement["quantity_delta"] == 5
    assert movement["balance_after"] == 15
    assert movement["unit_cost_paise"] == 18_500
    assert movement["reason"] is None
    assert movement["sale_id"] is None
    assert movement["created_by_name"] == "Retro Chibi Owner"

    assert inventory_state.session.commits == 1
    assert [entry["action"] for entry in inventory_state.session.activity] == ["product.stock_in"]
    metadata = inventory_state.session.activity[0]["metadata"]
    assert '"balance_after": 15' in metadata
    assert '"unit_cost_paise": 18500' in metadata
    assert inventory_state.inventory.movements[0].balance_after == 15


async def test_staff_cannot_stock_in(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/stock-in",
        json=_stock_in_payload(),
        headers=_auth(inventory_key, "staff"),
    )

    assert response.status_code == 403
    assert _error(response)["code"] == "FORBIDDEN"
    assert inventory_state.session.commits == 0
    assert inventory_state.inventory.movements == []
    assert inventory_state.products.products[products["tote"].id].stock_quantity == 10


@pytest.mark.parametrize(
    "payload",
    [
        {"quantity": 0, "unit_cost_paise": 18_500},
        {"quantity": 100_001, "unit_cost_paise": 18_500},
        {"quantity": 5, "unit_cost_paise": "18500"},
        {"quantity": 5, "unit_cost_paise": 18_500, "note": "x" * 301},
        {"quantity": 5, "unit_cost_paise": 18_500, "unexpected": True},
    ],
)
async def test_stock_in_validation(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/stock-in",
        json=payload,
        headers=_auth(inventory_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert inventory_state.session.commits == 0


# ---------------------------------------------------------------------------
# Adjustments
# ---------------------------------------------------------------------------


async def test_staff_adjustment_changes_stock_only_and_redacts_cost(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/adjustments",
        json={"quantity_delta": -2, "reason": "damage", "note": "Torn handle"},
        headers=_auth(inventory_key, "staff"),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["product"]["stock_quantity"] == 8
    assert "purchase_price_paise" not in body["product"]
    assert "inventory_value_paise" not in body["product"]
    assert "profit_margin_pct" not in body["product"]
    movement = body["movement"]
    assert movement["movement_type"] == "adjustment"
    assert movement["quantity_delta"] == -2
    assert movement["balance_after"] == 8
    assert movement["reason"] == "damage"
    assert movement["note"] == "Torn handle"
    assert "unit_cost_paise" not in movement

    stored = inventory_state.products.products[products["tote"].id]
    assert stored.purchase_price_paise == 18_000
    assert inventory_state.session.commits == 1
    assert [entry["action"] for entry in inventory_state.session.activity] == ["product.adjusted"]
    metadata = inventory_state.session.activity[0]["metadata"]
    assert '"reason": "damage"' in metadata
    assert "unit_cost" not in metadata


async def test_owner_adjustment_returns_cost_fields_in_product_and_null_cost_in_movement(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/adjustments",
        json={"quantity_delta": 3, "reason": "count_correction"},
        headers=_auth(inventory_key),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["product"]["purchase_price_paise"] == 18_000
    assert body["movement"]["unit_cost_paise"] is None
    assert body["movement"]["reason"] == "count_correction"
    assert body["movement"]["note"] is None


async def test_adjustment_below_zero_is_rejected_without_changes(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/adjustments",
        json={"quantity_delta": -11, "reason": "damage"},
        headers=_auth(inventory_key, "staff"),
    )

    assert response.status_code == 409
    error = _error(response)
    assert error["code"] == "INSUFFICIENT_STOCK"
    assert error["message"] == "Stock cannot go below zero."
    assert inventory_state.products.products[products["tote"].id].stock_quantity == 10
    assert inventory_state.inventory.movements == []
    assert inventory_state.session.commits == 0
    assert inventory_state.session.rollbacks == 1


@pytest.mark.parametrize(
    "payload",
    [
        {"quantity_delta": 0, "reason": "damage"},
        {"quantity_delta": -2},
        {"quantity_delta": -2, "reason": "stolen"},
        {"quantity_delta": -2, "reason": "other"},
        {"quantity_delta": -100_001, "reason": "damage"},
        {"quantity_delta": -2, "reason": "damage", "note": "x" * 301},
    ],
)
async def test_adjustment_validation(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/adjustments",
        json=payload,
        headers=_auth(inventory_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert inventory_state.session.commits == 0


async def test_other_reason_with_note_succeeds(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    response = await client.post(
        f"/products/{products['tote'].id}/adjustments",
        json={"quantity_delta": 1, "reason": "other", "note": "  Found in storeroom  "},
        headers=_auth(inventory_key),
    )

    assert response.status_code == 200
    assert response.json()["movement"]["note"] == "Found in storeroom"


async def test_archived_products_cannot_be_restocked_or_adjusted(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)
    archived_id = products["archived"].id

    stock_in = await client.post(
        f"/products/{archived_id}/stock-in",
        json=_stock_in_payload(),
        headers=_auth(inventory_key),
    )
    assert stock_in.status_code == 409
    assert _error(stock_in)["code"] == "PRODUCT_ARCHIVED"

    adjustment = await client.post(
        f"/products/{archived_id}/adjustments",
        json={"quantity_delta": 1, "reason": "other", "note": "Storeroom find"},
        headers=_auth(inventory_key, "staff"),
    )
    assert adjustment.status_code == 409
    assert _error(adjustment)["code"] == "PRODUCT_ARCHIVED"


async def test_missing_product_returns_not_found(
    client: AsyncClient,
    inventory_key: LocalKey,
) -> None:
    missing = uuid4()

    stock_in = await client.post(
        f"/products/{missing}/stock-in",
        json=_stock_in_payload(),
        headers=_auth(inventory_key),
    )
    assert stock_in.status_code == 404
    assert _error(stock_in)["code"] == "NOT_FOUND"

    adjustment = await client.post(
        f"/products/{missing}/adjustments",
        json={"quantity_delta": 1, "reason": "damage"},
        headers=_auth(inventory_key),
    )
    assert adjustment.status_code == 404
    assert _error(adjustment)["code"] == "NOT_FOUND"

    movements = await client.get(
        f"/products/{missing}/movements",
        headers=_auth(inventory_key),
    )
    assert movements.status_code == 404
    assert _error(movements)["code"] == "NOT_FOUND"


# ---------------------------------------------------------------------------
# Movement history
# ---------------------------------------------------------------------------


async def test_owner_movement_history_is_newest_first_and_paginated(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)
    tote = products["tote"]
    await _add_movement(
        inventory_state,
        tote,
        movement_type="stock_in",
        quantity_delta=10,
        balance_after=10,
    )
    await _add_movement(
        inventory_state,
        tote,
        movement_type="adjustment",
        quantity_delta=-2,
        balance_after=8,
        unit_cost_paise=None,
        reason="damage",
        note="Torn handle",
    )

    first_page = await client.get(
        f"/products/{tote.id}/movements",
        params={"page": 1, "page_size": 10},
        headers=_auth(inventory_key),
    )

    assert first_page.status_code == 200
    body = first_page.json()
    assert body["meta"] == {"page": 1, "page_size": 10, "total": 2, "total_pages": 1}
    assert [item["movement_type"] for item in body["data"]] == ["adjustment", "stock_in"]
    assert body["data"][0]["unit_cost_paise"] is None
    assert body["data"][1]["unit_cost_paise"] == 18_000

    second_page = await client.get(
        f"/products/{tote.id}/movements",
        params={"page": 2, "page_size": 10},
        headers=_auth(inventory_key),
    )
    assert second_page.status_code == 200
    assert second_page.json()["data"] == []


async def test_staff_movement_history_omits_cost_everywhere(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)
    await _add_movement(inventory_state, products["tote"])

    response = await client.get(
        f"/products/{products['tote'].id}/movements",
        headers=_auth(inventory_key, "staff"),
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert len(data) == 1
    assert "unit_cost_paise" not in data[0]
    assert data[0]["created_by_name"] == "Retro Chibi Owner"


async def test_empty_movement_history_and_invalid_page_size(
    client: AsyncClient,
    inventory_state: InventoryState,
    inventory_key: LocalKey,
) -> None:
    products = _seed(inventory_state)

    empty = await client.get(
        f"/products/{products['tote'].id}/movements",
        headers=_auth(inventory_key),
    )
    assert empty.status_code == 200
    assert empty.json()["data"] == []
    assert empty.json()["meta"]["total"] == 0

    invalid = await client.get(
        f"/products/{products['tote'].id}/movements",
        params={"page_size": 20},
        headers=_auth(inventory_key),
    )
    assert invalid.status_code == 422
    assert _error(invalid)["code"] == "VALIDATION_ERROR"


# ---------------------------------------------------------------------------
# Sale/void hooks for BE-SAL-01/03
# ---------------------------------------------------------------------------


async def test_sale_and_void_movement_helpers_write_ledger_rows_without_committing(
    inventory_state: InventoryState,
) -> None:
    products = _seed(inventory_state)
    tote = products["tote"]
    service = InventoryService(inventory_state.inventory, inventory_state.session)  # type: ignore[arg-type]
    user = CurrentUser(
        id=OWNER_ID,
        email="owner@retrochibi.in",
        full_name="Retro Chibi Owner",
        role="owner",
        is_active=True,
    )
    sale_id = uuid4()

    sale_movements = await service.apply_sale_movements(
        sale_id=sale_id,
        user=user,
        lines=[SaleMovementLine(product_id=tote.id, quantity=2, balance_after=8)],
    )
    void_movements = await service.apply_void_movements(
        sale_id=sale_id,
        user=user,
        lines=[SaleMovementLine(product_id=tote.id, quantity=2, balance_after=10)],
    )

    assert [(row.movement_type, row.quantity_delta) for row in sale_movements] == [("sale", -2)]
    assert [(row.movement_type, row.quantity_delta) for row in void_movements] == [("void", 2)]
    assert all(row.unit_cost_paise is None for row in sale_movements + void_movements)
    assert all(row.sale_id == sale_id for row in sale_movements + void_movements)
    assert inventory_state.session.commits == 0
    assert inventory_state.session.activity == []
