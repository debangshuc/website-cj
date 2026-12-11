"""BE-SAL-01 create-sale API tests: totals, snapshots, idempotency, roles and rollback.

Runs against the in-memory repositories in `sales_support`; no database or network. Real
row locking, unique constraints and transaction rollback are covered by
`test_sales_db.py` against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from datetime import UTC, datetime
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
from tests.sales_support import (
    CARD_ID,
    UPI_ID,
    FakeSalesRepository,
    make_payment_method,
)

from app.core.auth import CurrentUser, JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.sales.dependencies import get_sales_repository


@dataclass
class SalesState:
    products: FakeProductRepository
    inventory: FakeInventoryRepository
    sales: FakeSalesRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def sales_key() -> LocalKey:
    return generate_rsa_key("sales-key")


@pytest.fixture
def sales_state() -> SalesState:
    products = FakeProductRepository()
    return SalesState(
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
def sales_app(sales_key: LocalKey, sales_state: SalesState) -> FastAPI:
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
        fetcher=FakeJwks(sales_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: sales_state.session
    application.dependency_overrides[get_sales_repository] = lambda: sales_state.sales
    application.dependency_overrides[get_inventory_repository] = lambda: sales_state.inventory
    application.dependency_overrides[get_profile_repository] = lambda: sales_state.profiles
    return application


@pytest.fixture
async def client(sales_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=sales_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(state: SalesState) -> dict[str, ProductRecord]:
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


def _line(
    product: ProductRecord,
    *,
    quantity: int = 1,
    unit_price_paise: int | None = None,
) -> dict[str, Any]:
    line: dict[str, Any] = {"product_id": str(product.id), "quantity": quantity}
    if unit_price_paise is not None:
        line["unit_price_paise"] = unit_price_paise
    return line


def _payload(
    items: list[dict[str, Any]],
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "client_reference": str(uuid4()),
        "payment_method_id": str(UPI_ID),
        "items": items,
    }
    payload.update(overrides)
    return payload


def _items_by_product(body: dict[str, Any]) -> dict[UUID, dict[str, Any]]:
    return {UUID(item["product_id"]): item for item in body["items"]}


def _movements_by_product(state: SalesState) -> dict[UUID, Any]:
    return {movement.product_id: movement for movement in state.inventory.movements}


async def test_owner_multi_line_totals_stock_movements_and_activity(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    payload = _payload(
        [
            _line(products["pin"], quantity=2, unit_price_paise=39_900),
            _line(products["tee"], quantity=1, unit_price_paise=12_900),
        ],
        customer_name="  A. Sharma  ",
        customer_phone=" 98765 43210 ",
        note="  Gift wrap  ",
        sold_at="2026-12-10T10:00:00+05:30",
    )

    response = await client.post("/sales", json=payload, headers=_auth(sales_key))

    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    body = response.json()["data"]
    assert body["sale_code"] == "RC-000001"
    assert body["status"] == "completed"
    assert body["payment_method_name"] == "UPI"
    assert body["customer_name"] == "A. Sharma"
    assert body["customer_phone"] == "98765 43210"
    assert body["note"] == "Gift wrap"
    assert body["created_by"] == str(OWNER_ID)
    assert body["created_by_name"] == "Retro Chibi Owner"
    # ₹927 total, ₹400 cost, ₹527 gross profit (AC-20).
    assert body["subtotal_paise"] == 92_700
    assert body["total_paise"] == 92_700
    assert body["total_cost_paise"] == 40_000
    assert body["gross_profit_paise"] == 52_700

    items = _items_by_product(body)
    assert items[products["pin"].id]["product_name"] == "Chibi Enamel Pin"
    assert items[products["pin"].id]["sku"] == "PIN-001"
    assert items[products["pin"].id]["quantity"] == 2
    assert items[products["pin"].id]["line_total_paise"] == 79_800
    assert items[products["pin"].id]["line_cost_paise"] == 36_000
    assert items[products["pin"].id]["line_profit_paise"] == 43_800
    assert items[products["tee"].id]["line_total_paise"] == 12_900
    assert items[products["tee"].id]["line_cost_paise"] == 4_000
    assert items[products["tee"].id]["line_profit_paise"] == 8_900

    assert sales_state.products.products[products["pin"].id].stock_quantity == 8
    assert sales_state.products.products[products["tee"].id].stock_quantity == 4
    movements = _movements_by_product(sales_state)
    assert len(movements) == 2
    assert movements[products["pin"].id].movement_type == "sale"
    assert movements[products["pin"].id].quantity_delta == -2
    assert movements[products["pin"].id].balance_after == 8
    assert movements[products["pin"].id].sale_id == UUID(body["id"])
    assert movements[products["tee"].id].quantity_delta == -1
    assert movements[products["tee"].id].balance_after == 4

    assert sales_state.session.commits == 1
    assert len(sales_state.session.activity) == 1
    entry = sales_state.session.activity[0]
    assert entry["action"] == "sale.created"
    assert entry["entity_type"] == "sale"
    assert entry["entity_id"] == UUID(body["id"])
    assert entry["actor_id"] == OWNER_ID
    metadata = json.loads(entry["metadata"])
    assert metadata["sale_code"] == "RC-000001"
    assert metadata["item_count"] == 2
    assert metadata["units_count"] == 3
    assert metadata["total_paise"] == 92_700


async def test_staff_create_is_redacted_and_still_records_cost(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)

    response = await client.post(
        "/sales",
        json=_payload([_line(products["pin"], quantity=1)]),
        headers=_auth(sales_key, "staff"),
    )

    assert response.status_code == 201
    body = response.json()["data"]
    assert "total_cost_paise" not in body
    assert "gross_profit_paise" not in body
    assert body["subtotal_paise"] == 39_900
    assert body["total_paise"] == 39_900
    item = body["items"][0]
    assert "unit_cost_paise" not in item
    assert "line_cost_paise" not in item
    assert "line_profit_paise" not in item
    assert item["line_total_paise"] == 39_900

    stored = sales_state.sales.sales[UUID(body["id"])]
    assert stored.total_cost_paise == 18_000
    assert stored.gross_profit_paise == 21_900
    assert sales_state.session.activity[0]["actor_name"] == "Retro Chibi Staff"


async def test_price_override_is_snapshotted_without_changing_the_product(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    pin = products["pin"]

    response = await client.post(
        "/sales",
        json=_payload([_line(pin, quantity=1, unit_price_paise=29_900)]),
        headers=_auth(sales_key),
    )

    assert response.status_code == 201
    body = response.json()["data"]
    assert body["total_paise"] == 29_900
    item = body["items"][0]
    assert item["unit_price_paise"] == 29_900
    assert item["unit_cost_paise"] == 18_000
    assert item["line_profit_paise"] == 11_900
    assert sales_state.products.products[pin.id].selling_price_paise == 39_900

    # Renaming and repricing later must not rewrite the stored snapshots.
    sales_state.products.products[pin.id] = replace(
        sales_state.products.products[pin.id],
        name="Renamed Pin",
        selling_price_paise=49_900,
        purchase_price_paise=20_000,
    )
    stored = sales_state.sales.sales[UUID(body["id"])]
    assert stored.items[0].product_name == "Chibi Enamel Pin"
    assert stored.items[0].unit_price_paise == 29_900
    assert stored.items[0].unit_cost_paise == 18_000


async def test_retry_replays_and_a_changed_payload_conflicts(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    payload = _payload(
        [
            _line(products["pin"], quantity=2),
            _line(products["tee"], quantity=1),
        ]
    )

    first = await client.post("/sales", json=payload, headers=_auth(sales_key))
    assert first.status_code == 201
    sale_id = first.json()["data"]["id"]

    replay = await client.post("/sales", json=payload, headers=_auth(sales_key))
    assert replay.status_code == 200
    assert replay.json()["data"]["id"] == sale_id
    assert replay.json()["data"]["sale_code"] == "RC-000001"
    assert len(sales_state.sales.sales) == 1
    assert sales_state.products.products[products["pin"].id].stock_quantity == 8
    assert sales_state.products.products[products["tee"].id].stock_quantity == 4
    assert len(sales_state.inventory.movements) == 2
    assert sales_state.session.commits == 1

    changed = {**payload, "items": [_line(products["pin"], quantity=3)]}
    conflict = await client.post("/sales", json=changed, headers=_auth(sales_key))
    assert conflict.status_code == 409
    error = _error(conflict)
    assert error["code"] == "IDEMPOTENCY_CONFLICT"
    assert error["details"]["sale_code"] == "RC-000001"
    assert len(sales_state.sales.sales) == 1
    assert sales_state.products.products[products["pin"].id].stock_quantity == 8


async def test_oversell_returns_details_and_rolls_everything_back(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    payload = _payload(
        [
            _line(products["tee"], quantity=1),
            _line(products["pin"], quantity=99),
        ]
    )

    response = await client.post("/sales", json=payload, headers=_auth(sales_key))

    assert response.status_code == 409
    error = _error(response)
    assert error["code"] == "INSUFFICIENT_STOCK"
    assert error["message"] == "Not enough stock for 1 item(s)."
    failure = error["details"]["items"][0]
    assert failure["product_id"] == str(products["pin"].id)
    assert failure["product_name"] == "Chibi Enamel Pin"
    assert failure["requested"] == 99
    assert failure["available"] == 10

    assert sales_state.sales.sales == {}
    assert sales_state.inventory.movements == []
    assert sales_state.session.activity == []
    assert sales_state.session.commits == 0
    assert sales_state.session.rollbacks == 1
    assert sales_state.products.products[products["pin"].id].stock_quantity == 10
    assert sales_state.products.products[products["tee"].id].stock_quantity == 5


async def test_archived_and_missing_products_are_rejected(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    _seed(sales_state)
    archived = make_product(
        name="Retired Tee",
        sku="OLD-001",
        stock_quantity=0,
        is_active=False,
    )
    sales_state.products.products[archived.id] = archived

    archived_response = await client.post(
        "/sales",
        json=_payload([_line(archived, quantity=1)]),
        headers=_auth(sales_key),
    )
    assert archived_response.status_code == 409
    assert _error(archived_response)["code"] == "PRODUCT_ARCHIVED"

    missing_id = uuid4()
    missing_response = await client.post(
        "/sales",
        json=_payload([{"product_id": str(missing_id), "quantity": 1}]),
        headers=_auth(sales_key),
    )
    assert missing_response.status_code == 404
    error = _error(missing_response)
    assert error["code"] == "NOT_FOUND"
    assert error["details"]["product_ids"] == [str(missing_id)]
    assert sales_state.sales.sales == {}
    assert sales_state.inventory.movements == []


async def test_duplicate_product_lines_and_item_count_limits(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    pin = products["pin"]

    duplicate = await client.post(
        "/sales",
        json=_payload(
            [
                _line(pin, quantity=1),
                _line(pin, quantity=2),
            ]
        ),
        headers=_auth(sales_key),
    )
    assert duplicate.status_code == 422
    assert _error(duplicate)["code"] == "DUPLICATE_PRODUCT_LINE"

    empty = await client.post(
        "/sales",
        json=_payload([]),
        headers=_auth(sales_key),
    )
    assert empty.status_code == 422
    assert _error(empty)["code"] == "VALIDATION_ERROR"

    too_many = await client.post(
        "/sales",
        json=_payload([{"product_id": str(uuid4()), "quantity": 1} for _ in range(51)]),
        headers=_auth(sales_key),
    )
    assert too_many.status_code == 422
    assert _error(too_many)["code"] == "VALIDATION_ERROR"
    assert sales_state.sales.sales == {}


async def test_sale_date_rules(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    products = _seed(sales_state)
    fixed = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.sales.service.utcnow", lambda: fixed)

    past = await client.post(
        "/sales",
        json=_payload(
            [_line(products["pin"])],
            sold_at="2026-12-10T10:00:00+05:30",
        ),
        headers=_auth(sales_key),
    )
    assert past.status_code == 201
    assert past.json()["data"]["sold_at"] == "2026-12-10T04:30:00Z"

    boundary = await client.post(
        "/sales",
        json=_payload(
            [_line(products["pin"])],
            sold_at="2026-12-11T17:35:00+05:30",
        ),
        headers=_auth(sales_key),
    )
    assert boundary.status_code == 201

    future = await client.post(
        "/sales",
        json=_payload(
            [_line(products["pin"])],
            sold_at="2026-12-11T17:35:01+05:30",
        ),
        headers=_auth(sales_key),
    )
    assert future.status_code == 422
    assert _error(future)["code"] == "FUTURE_SALE_DATE"
    assert len(sales_state.sales.sales) == 2


async def test_replay_does_not_depend_on_current_payment_method_state(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)
    payload = _payload([_line(products["pin"])])

    first = await client.post("/sales", json=payload, headers=_auth(sales_key))
    assert first.status_code == 201

    sales_state.sales.payment_methods[UPI_ID] = make_payment_method(
        UPI_ID,
        "UPI",
        is_active=False,
    )
    replay = await client.post("/sales", json=payload, headers=_auth(sales_key))
    assert replay.status_code == 200
    assert replay.json()["data"]["id"] == first.json()["data"]["id"]


async def test_payment_method_must_exist_and_be_active(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = _seed(sales_state)

    inactive = await client.post(
        "/sales",
        json=_payload([_line(products["pin"])], payment_method_id=str(CARD_ID)),
        headers=_auth(sales_key),
    )
    assert inactive.status_code == 422
    assert _error(inactive)["code"] == "VALIDATION_ERROR"
    assert _error(inactive)["message"] == "Choose an active payment method."

    unknown = await client.post(
        "/sales",
        json=_payload([_line(products["pin"])], payment_method_id=str(uuid4())),
        headers=_auth(sales_key),
    )
    assert unknown.status_code == 422
    assert _error(unknown)["code"] == "VALIDATION_ERROR"
    assert sales_state.sales.sales == {}


@pytest.mark.parametrize(
    "overrides",
    [
        {"customer_name": "x" * 121},
        {"customer_phone": "1" * 21},
        {"note": "x" * 501},
        {"sold_at": "2026-12-11T10:00:00"},
        {"discount_paise": 1},
    ],
)
async def test_request_validation(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
    overrides: dict[str, Any],
) -> None:
    products = _seed(sales_state)

    response = await client.post(
        "/sales",
        json=_payload([_line(products["pin"])], **overrides),
        headers=_auth(sales_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert sales_state.sales.sales == {}


@pytest.mark.parametrize(
    "line",
    [
        {"quantity": 0},
        {"quantity": 100_001},
        {"quantity": "1"},
        {"unit_price_paise": "39900"},
        {"unit_price_paise": 100_000_001},
        {"unexpected": True},
    ],
)
async def test_line_validation(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
    line: dict[str, Any],
) -> None:
    products = _seed(sales_state)

    payload_line = {"product_id": str(products["pin"].id), "quantity": 1, **line}
    response = await client.post(
        "/sales",
        json=_payload([payload_line]),
        headers=_auth(sales_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert sales_state.sales.sales == {}


async def test_sale_total_limit_is_enforced(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    expensive = make_product(
        name="Huge Order",
        sku="HUGE-001",
        stock_quantity=200_000,
        purchase_price_paise=1,
        selling_price_paise=100_000_000,
    )
    sales_state.products.products[expensive.id] = expensive

    response = await client.post(
        "/sales",
        json=_payload([_line(expensive, quantity=100_000)]),
        headers=_auth(sales_key),
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert _error(response)["message"] == "The sale total is too large."
    assert sales_state.sales.sales == {}


async def test_fifty_lines_and_zero_price_are_accepted(
    client: AsyncClient,
    sales_state: SalesState,
    sales_key: LocalKey,
) -> None:
    products = [
        make_product(
            name=f"Bulk Item {index}",
            sku=f"BULK-{index:03d}",
            stock_quantity=1,
            purchase_price_paise=0,
            selling_price_paise=100,
        )
        for index in range(50)
    ]
    for product in products:
        sales_state.products.products[product.id] = product

    payload = _payload(
        [
            _line(product, quantity=1, unit_price_paise=0 if index == 0 else 100)
            for index, product in enumerate(products)
        ]
    )
    response = await client.post("/sales", json=payload, headers=_auth(sales_key))

    assert response.status_code == 201
    body = response.json()["data"]
    assert len(body["items"]) == 50
    assert body["total_paise"] == 49 * 100
    zero_line = next(item for item in body["items"] if item["product_id"] == str(products[0].id))
    assert zero_line["unit_price_paise"] == 0
    assert zero_line["line_profit_paise"] == 0
    assert sales_state.session.commits == 1


async def test_authentication_is_required(client: AsyncClient) -> None:
    response = await client.post("/sales", json={})

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


def test_current_user_staff_has_sales_create_permission() -> None:
    user = CurrentUser(
        id=STAFF_ID,
        email="staff@retrochibi.in",
        full_name="Retro Chibi Staff",
        role="staff",
        is_active=True,
    )
    from app.core.permissions import has_permission

    assert has_permission(user, "sales.create") is True
