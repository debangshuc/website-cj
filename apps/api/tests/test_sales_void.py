"""BE-SAL-03 void-sale API tests: stock restore, exclusion, repeat, roles and reason.

Runs against the in-memory repositories in `sales_support`; no database or network. Real
row locking, transaction rollback and concurrent voids are covered by
`test_sales_void_db.py` against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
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
from tests.sales_support import CARD_ID, UPI_ID, FakeSalesRepository, make_payment_method

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.sales.dependencies import get_sales_repository


@dataclass
class VoidState:
    products: FakeProductRepository
    inventory: FakeInventoryRepository
    sales: FakeSalesRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def void_key() -> LocalKey:
    return generate_rsa_key("void-key")


@pytest.fixture
def void_state() -> VoidState:
    products = FakeProductRepository()
    return VoidState(
        products=products,
        inventory=FakeInventoryRepository(products),
        sales=FakeSalesRepository(
            products,
            make_payment_method(UPI_ID, "UPI"),
            make_payment_method(CARD_ID, "Card", is_active=False),
        ),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def void_app(void_key: LocalKey, void_state: VoidState) -> FastAPI:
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
        fetcher=FakeJwks(void_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: void_state.session
    application.dependency_overrides[get_sales_repository] = lambda: void_state.sales
    application.dependency_overrides[get_inventory_repository] = lambda: void_state.inventory
    application.dependency_overrides[get_profile_repository] = lambda: void_state.profiles
    return application


@pytest.fixture
async def client(void_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=void_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(state: VoidState) -> dict[str, ProductRecord]:
    pin = make_product(
        name="Chibi Enamel Pin",
        sku="PIN-001",
        stock_quantity=10,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    tee = make_product(
        name="Retro Tee",
        sku="TEE-001",
        stock_quantity=5,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    state.products.products[pin.id] = pin
    state.products.products[tee.id] = tee
    return {"pin": pin, "tee": tee}


async def _create(
    client: AsyncClient,
    key: LocalKey,
    products: dict[str, ProductRecord],
) -> dict[str, Any]:
    payload = {
        "client_reference": str(uuid4()),
        "sold_at": "2026-12-10T10:00:00+05:30",
        "payment_method_id": str(UPI_ID),
        "customer_name": "A. Sharma",
        "items": [
            {"product_id": str(products["pin"].id), "quantity": 2},
            {"product_id": str(products["tee"].id), "quantity": 1},
        ],
    }
    response = await client.post("/sales", json=payload, headers=_auth(key))
    assert response.status_code == 201, response.text
    return response.json()["data"]


def _void_movements(state: VoidState) -> list[Any]:
    return [row for row in state.inventory.movements if row.movement_type == "void"]


async def test_owner_void_restores_stock_movements_metadata_and_excludes_summary(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)

    response = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "  Wrong quantity entered  "},
        headers=_auth(void_key),
    )

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()["data"]
    assert body["id"] == sale["id"]
    assert body["status"] == "void"
    assert body["voided_at"] is not None
    assert body["voided_by"] == str(OWNER_ID)
    assert body["voided_by_name"] == "Retro Chibi Owner"
    assert body["void_reason"] == "Wrong quantity entered"
    # Stored totals and snapshots are retained for audit (09-business-rules §5.7).
    assert body["total_paise"] == 92_700
    assert body["total_cost_paise"] == 40_000
    assert body["gross_profit_paise"] == 52_700
    assert {item["sku"] for item in body["items"]} == {"PIN-001", "TEE-001"}

    assert void_state.products.products[products["pin"].id].stock_quantity == 10
    assert void_state.products.products[products["tee"].id].stock_quantity == 5
    movements = _void_movements(void_state)
    assert len(movements) == 2
    by_product = {row.product_id: row for row in movements}
    assert by_product[products["pin"].id].quantity_delta == 2
    assert by_product[products["pin"].id].balance_after == 10
    assert by_product[products["pin"].id].sale_id == UUID(sale["id"])
    assert by_product[products["tee"].id].quantity_delta == 1
    assert by_product[products["tee"].id].balance_after == 5

    assert void_state.session.commits == 2
    assert void_state.session.rollbacks == 0
    actions = [entry["action"] for entry in void_state.session.activity]
    assert actions == ["sale.created", "sale.voided"]
    entry = void_state.session.activity[1]
    assert entry["entity_type"] == "sale"
    assert entry["entity_id"] == UUID(sale["id"])
    assert entry["actor_id"] == OWNER_ID
    metadata = json.loads(entry["metadata"])
    assert metadata == {
        "sale_code": sale["sale_code"],
        "item_count": 2,
        "units_count": 3,
        "total_paise": 92_700,
        "reason": "Wrong quantity entered",
    }
    assert sale["sale_code"] in entry["summary"]

    # The sale remains visible, but revenue/profit/units exclude it.
    listing = await client.get(
        "/sales?from=2026-12-10&to=2026-12-10",
        headers=_auth(void_key),
    )
    assert listing.status_code == 200
    listed = listing.json()
    assert listed["meta"]["total"] == 1
    assert listed["data"][0]["sale_code"] == sale["sale_code"]
    assert listed["data"][0]["status"] == "void"
    assert listed["summary"] == {
        "sales_count": 0,
        "units_count": 0,
        "revenue_paise": 0,
        "gross_profit_paise": 0,
    }

    detail = await client.get(f"/sales/{sale['id']}", headers=_auth(void_key))
    assert detail.status_code == 200
    assert detail.json()["data"]["status"] == "void"
    assert detail.json()["data"]["void_reason"] == "Wrong quantity entered"


async def test_repeat_void_returns_409_and_never_restores_twice(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)
    headers = _auth(void_key)

    first = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "Wrong quantity entered"},
        headers=headers,
    )
    assert first.status_code == 200

    repeat = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "Wrong quantity entered again"},
        headers=headers,
    )
    assert repeat.status_code == 409
    error = _error(repeat)
    assert error["code"] == "SALE_ALREADY_VOID"
    assert error["message"] == "This sale was already voided."

    assert void_state.products.products[products["pin"].id].stock_quantity == 10
    assert void_state.products.products[products["tee"].id].stock_quantity == 5
    assert len(_void_movements(void_state)) == 2
    assert void_state.session.commits == 2  # create + first void only
    assert [entry["action"] for entry in void_state.session.activity] == [
        "sale.created",
        "sale.voided",
    ]


async def test_staff_cannot_void_and_nothing_changes(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)

    response = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "Wrong quantity entered"},
        headers=_auth(void_key, "staff"),
    )

    assert response.status_code == 403
    assert _error(response)["code"] == "FORBIDDEN"
    assert void_state.products.products[products["pin"].id].stock_quantity == 8
    assert void_state.products.products[products["tee"].id].stock_quantity == 4
    assert _void_movements(void_state) == []
    assert void_state.sales.sales[UUID(sale["id"])].status == "completed"
    assert void_state.session.commits == 1


async def test_archived_product_blocks_void_without_stock_change(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)

    # The physical product was archived after the sale; restoring stock to it would
    # violate the zero-stock archive rule (AC-32).
    void_state.products.products[products["tee"].id] = replace(
        void_state.products.products[products["tee"].id],
        is_active=False,
    )

    response = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "Wrong quantity entered"},
        headers=_auth(void_key),
    )

    assert response.status_code == 409
    error = _error(response)
    assert error["code"] == "PRODUCT_ARCHIVED"
    assert "Restore the product" in error["message"]
    assert error["details"]["items"] == [
        {
            "product_id": str(products["tee"].id),
            "product_name": "Retro Tee",
            "sku": "TEE-001",
        }
    ]
    assert void_state.products.products[products["pin"].id].stock_quantity == 8
    assert void_state.products.products[products["tee"].id].stock_quantity == 4
    assert _void_movements(void_state) == []
    assert void_state.sales.sales[UUID(sale["id"])].status == "completed"
    assert void_state.session.commits == 1
    assert void_state.session.rollbacks == 1
    assert [entry["action"] for entry in void_state.session.activity] == ["sale.created"]


async def test_void_not_found(client: AsyncClient, void_key: LocalKey) -> None:
    response = await client.post(
        f"/sales/{uuid4()}/void",
        json={"reason": "Wrong quantity entered"},
        headers=_auth(void_key),
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_void_requires_authentication(client: AsyncClient) -> None:
    response = await client.post(
        f"/sales/{uuid4()}/void",
        json={"reason": "Wrong quantity entered"},
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"reason": ""},
        {"reason": "  a  "},
        {"reason": "ab"},
        {"reason": "x" * 301},
        {"reason": 123},
        {"reason": "Valid reason", "extra": True},
    ],
)
async def test_void_reason_validation(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)

    response = await client.post(
        f"/sales/{sale['id']}/void",
        json=payload,
        headers=_auth(void_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert void_state.products.products[products["pin"].id].stock_quantity == 8
    assert _void_movements(void_state) == []
    assert void_state.sales.sales[UUID(sale["id"])].status == "completed"


async def test_void_rolls_back_when_the_sale_update_fails(
    client: AsyncClient,
    void_state: VoidState,
    void_key: LocalKey,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    products = _seed(void_state)
    sale = await _create(client, void_key, products)

    async def _explode(sale_id: UUID, values: Any) -> None:
        raise RuntimeError("simulated write failure")

    monkeypatch.setattr(void_state.sales, "void_sale", _explode)

    response = await client.post(
        f"/sales/{sale['id']}/void",
        json={"reason": "Wrong quantity entered"},
        headers=_auth(void_key),
    )

    assert response.status_code == 500
    assert _error(response)["code"] == "INTERNAL_ERROR"
    assert void_state.session.rollbacks == 1
    assert void_state.session.commits == 1
    assert void_state.sales.sales[UUID(sale["id"])].status == "completed"
    assert [entry["action"] for entry in void_state.session.activity] == ["sale.created"]
