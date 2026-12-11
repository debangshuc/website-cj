"""BE-SAL-02 sales read/detail API tests: filters, summary, pagination and redaction.

Runs against the in-memory repositories in `sales_support`; the real SQL date
boundaries and aggregates are covered by `test_sales_read_db.py` against the
disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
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
from tests.catalog_support import BASE_TIME, FakeProductRepository, FakeSession, make_product
from tests.inventory_support import FakeInventoryRepository
from tests.sales_support import CASH_ID, UPI_ID, FakeSalesRepository, make_payment_method

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.sales.dependencies import get_sales_repository


@dataclass
class SalesReadState:
    products: FakeProductRepository
    inventory: FakeInventoryRepository
    sales: FakeSalesRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def read_key() -> LocalKey:
    return generate_rsa_key("sales-read-key")


@pytest.fixture
def read_state() -> SalesReadState:
    products = FakeProductRepository()
    return SalesReadState(
        products=products,
        inventory=FakeInventoryRepository(products),
        sales=FakeSalesRepository(
            products,
            make_payment_method(CASH_ID, "Cash"),
            make_payment_method(UPI_ID, "UPI"),
        ),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def read_app(read_key: LocalKey, read_state: SalesReadState) -> FastAPI:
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
        fetcher=FakeJwks(read_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: read_state.session
    application.dependency_overrides[get_sales_repository] = lambda: read_state.sales
    application.dependency_overrides[get_inventory_repository] = lambda: read_state.inventory
    application.dependency_overrides[get_profile_repository] = lambda: read_state.profiles
    return application


@pytest.fixture
async def client(read_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=read_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed_products(state: SalesReadState) -> dict[str, ProductRecord]:
    pin = make_product(
        name="Chibi Enamel Pin",
        sku="PIN-001",
        stock_quantity=50,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    tee = make_product(
        name="Retro Tee",
        sku="TEE-001",
        stock_quantity=50,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    state.products.products[pin.id] = pin
    state.products.products[tee.id] = tee
    return {"pin": pin, "tee": tee}


async def _create(
    client: AsyncClient,
    key: LocalKey,
    product: ProductRecord,
    *,
    sold_at: str,
    quantity: int = 1,
    payment_method_id: UUID = UPI_ID,
    customer_name: str | None = None,
    customer_phone: str | None = None,
    role: str = "owner",
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "client_reference": str(uuid4()),
        "payment_method_id": str(payment_method_id),
        "sold_at": sold_at,
        "items": [{"product_id": str(product.id), "quantity": quantity}],
    }
    if customer_name is not None:
        payload["customer_name"] = customer_name
    if customer_phone is not None:
        payload["customer_phone"] = customer_phone
    response = await client.post("/sales", json=payload, headers=_auth(key, role))
    assert response.status_code == 201, response.text
    return response.json()["data"]


def _void(state: SalesReadState, sale: dict[str, Any]) -> None:
    sale_id = UUID(sale["id"])
    state.sales.sales[sale_id] = replace(
        state.sales.sales[sale_id],
        status="void",
        voided_at=BASE_TIME + timedelta(minutes=30),
        voided_by=OWNER_ID,
        voided_by_name="Retro Chibi Owner",
        void_reason="Wrong quantity entered",
    )


@pytest.fixture(autouse=True)
def _frozen_now(monkeypatch: pytest.MonkeyPatch) -> None:
    fixed = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.sales.service.utcnow", lambda: fixed)


async def test_default_range_summary_and_voided_visibility(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    products = _seed_products(read_state)
    inside_old = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-11-12T00:00:00+05:30",
        quantity=2,
        customer_name="Boundary Buyer",
    )
    inside_new = await _create(
        client,
        read_key,
        products["tee"],
        sold_at="2026-12-10T10:00:00+05:30",
        customer_name="Recent Buyer",
        customer_phone="98765 43210",
    )
    outside = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-11-11T23:59:59+05:30",
        customer_name="Old Buyer",
    )

    response = await client.get("/sales", headers=_auth(read_key))

    assert response.status_code == 200
    body = response.json()
    codes = [item["sale_code"] for item in body["data"]]
    assert codes == [inside_new["sale_code"], inside_old["sale_code"]]
    assert outside["sale_code"] not in codes
    assert body["meta"] == {"page": 1, "page_size": 25, "total": 2, "total_pages": 1}

    assert all(item["status"] == "completed" for item in body["data"])
    assert body["summary"]["sales_count"] == 2
    assert body["summary"]["units_count"] == 3
    assert body["summary"]["revenue_paise"] == 92_700
    assert body["summary"]["gross_profit_paise"] == 52_700

    newest = body["data"][0]
    assert newest["items_count"] == 1
    assert newest["units_count"] == 1
    assert newest["payment_method_name"] == "UPI"
    assert newest["created_by_name"] == "Retro Chibi Owner"


async def test_voided_sales_remain_visible_but_are_excluded_from_summary(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    products = _seed_products(read_state)
    completed = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-12-10T10:00:00+05:30",
        quantity=2,
    )
    voided = await _create(
        client,
        read_key,
        products["tee"],
        sold_at="2026-12-10T11:00:00+05:30",
    )
    _void(read_state, voided)

    response = await client.get(
        "/sales?from=2026-12-10&to=2026-12-10",
        headers=_auth(read_key),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["total"] == 2
    statuses = {item["sale_code"]: item["status"] for item in body["data"]}
    assert statuses[completed["sale_code"]] == "completed"
    assert statuses[voided["sale_code"]] == "void"
    # Summary counts completed sales only, while both rows remain listed.
    assert body["summary"]["sales_count"] == 1
    assert body["summary"]["units_count"] == 2
    assert body["summary"]["revenue_paise"] == 79_800

    void_filter = await client.get(
        "/sales?from=2026-12-10&to=2026-12-10&status=void",
        headers=_auth(read_key),
    )
    assert void_filter.status_code == 200
    void_body = void_filter.json()
    assert void_body["meta"]["total"] == 1
    assert void_body["data"][0]["sale_code"] == voided["sale_code"]
    assert void_body["summary"] == {
        "sales_count": 0,
        "units_count": 0,
        "revenue_paise": 0,
        "gross_profit_paise": 0,
    }


async def test_staff_list_and_detail_omit_cost_and_profit(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    products = _seed_products(read_state)
    sale = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-12-10T10:00:00+05:30",
        quantity=2,
        customer_name="A. Sharma",
    )

    listing = await client.get(
        "/sales?from=2026-12-10&to=2026-12-10",
        headers=_auth(read_key, "staff"),
    )
    assert listing.status_code == 200
    body = listing.json()
    assert body["summary"] == {"sales_count": 1, "units_count": 2}
    assert "gross_profit_paise" not in body["data"][0]
    assert body["data"][0]["total_paise"] == 79_800
    assert "revenue_paise" not in body["summary"]

    detail = await client.get(f"/sales/{sale['id']}", headers=_auth(read_key, "staff"))
    assert detail.status_code == 200
    data = detail.json()["data"]
    assert data["total_paise"] == 79_800
    assert data["status"] == "completed"
    assert data["created_by_name"] == "Retro Chibi Owner"
    for field in ("total_cost_paise", "gross_profit_paise", "gross_margin_pct"):
        assert field not in data
    for field in ("unit_cost_paise", "line_cost_paise", "line_profit_paise"):
        assert field not in data["items"][0]

    owner_detail = await client.get(f"/sales/{sale['id']}", headers=_auth(read_key))
    assert owner_detail.status_code == 200
    owner_data = owner_detail.json()["data"]
    assert owner_data["total_cost_paise"] == 36_000
    assert owner_data["gross_profit_paise"] == 43_800
    assert owner_data["gross_margin_pct"] == 54.89
    assert owner_data["items"][0]["unit_cost_paise"] == 18_000


async def test_search_filters_sort_and_pagination(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    products = _seed_products(read_state)
    first = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-12-08T10:00:00+05:30",
        quantity=1,
        payment_method_id=CASH_ID,
        customer_name="100% Cotton Fan",
        customer_phone="90000 00001",
    )
    second = await _create(
        client,
        read_key,
        products["tee"],
        sold_at="2026-12-09T10:00:00+05:30",
        quantity=3,
        payment_method_id=UPI_ID,
        customer_name="A. Sharma",
        customer_phone="98765 43210",
    )
    third = await _create(
        client,
        read_key,
        products["pin"],
        sold_at="2026-12-10T10:00:00+05:30",
        quantity=2,
        payment_method_id=UPI_ID,
        customer_name="B. Iyer",
    )
    params = "from=2026-12-08&to=2026-12-10"

    by_code = await client.get(f"/sales?{params}&q={third['sale_code']}", headers=_auth(read_key))
    assert [item["id"] for item in by_code.json()["data"]] == [third["id"]]

    by_customer = await client.get(f"/sales?{params}&q=sharma", headers=_auth(read_key))
    assert [item["id"] for item in by_customer.json()["data"]] == [second["id"]]

    by_phone = await client.get(f"/sales?{params}&q=98765", headers=_auth(read_key))
    assert [item["id"] for item in by_phone.json()["data"]] == [second["id"]]

    literal_percent = await client.get(f"/sales?{params}&q=100%25", headers=_auth(read_key))
    assert [item["id"] for item in literal_percent.json()["data"]] == [first["id"]]
    literal_underscore = await client.get(f"/sales?{params}&q=100_", headers=_auth(read_key))
    assert literal_underscore.json()["data"] == []

    by_payment = await client.get(
        f"/sales?{params}&payment={CASH_ID}",
        headers=_auth(read_key),
    )
    assert [item["id"] for item in by_payment.json()["data"]] == [first["id"]]

    by_product = await client.get(
        f"/sales?{params}&product={products['tee'].id}",
        headers=_auth(read_key),
    )
    assert [item["id"] for item in by_product.json()["data"]] == [second["id"]]

    by_total = await client.get(f"/sales?{params}&sort=total_desc", headers=_auth(read_key))
    assert [item["id"] for item in by_total.json()["data"]] == [
        third["id"],
        first["id"],
        second["id"],
    ]

    by_profit = await client.get(f"/sales?{params}&sort=profit_desc", headers=_auth(read_key))
    assert next(item["id"] for item in by_profit.json()["data"]) == third["id"]

    oldest = await client.get(f"/sales?{params}&sort=sold_at_asc", headers=_auth(read_key))
    assert [item["id"] for item in oldest.json()["data"]] == [
        first["id"],
        second["id"],
        third["id"],
    ]

    page_two = await client.get(
        f"/sales?{params}&sort=sold_at_asc&page=2&page_size=2",
        headers=_auth(read_key),
    )
    page_body = page_two.json()
    assert [item["id"] for item in page_body["data"]] == [third["id"]]
    assert page_body["meta"] == {
        "page": 2,
        "page_size": 2,
        "total": 3,
        "total_pages": 2,
    }

    out_of_range = await client.get(
        f"/sales?{params}&page=99",
        headers=_auth(read_key),
    )
    assert out_of_range.status_code == 200
    assert out_of_range.json()["data"] == []
    assert out_of_range.json()["meta"]["total"] == 3


async def test_invalid_query_parameters(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    _seed_products(read_state)

    cases = [
        ("/sales?status=cancelled", "INVALID_FILTER"),
        ("/sales?sort=profit_asc", "INVALID_SORT"),
        ("/sales?from=2026-12-10&to=2026-12-09", "INVALID_FILTER"),
        ("/sales?from=2020-01-01&to=2022-01-02", "RANGE_TOO_LARGE"),
        (f"/sales?q={'x' * 101}", "VALIDATION_ERROR"),
        ("/sales?page=0", "VALIDATION_ERROR"),
        ("/sales?page_size=101", "VALIDATION_ERROR"),
        ("/sales?payment=not-a-uuid", "VALIDATION_ERROR"),
    ]
    for url, code in cases:
        response = await client.get(url, headers=_auth(read_key))
        assert response.status_code == 422, (url, response.text)
        assert _error(response)["code"] == code, url

    staff_profit_sort = await client.get(
        "/sales?sort=profit_desc",
        headers=_auth(read_key, "staff"),
    )
    assert staff_profit_sort.status_code == 422
    assert _error(staff_profit_sort)["code"] == "INVALID_SORT"

    unauthorized = await client.get("/sales")
    assert unauthorized.status_code == 401


async def test_detail_not_found_and_authentication(
    client: AsyncClient,
    read_state: SalesReadState,
    read_key: LocalKey,
) -> None:
    _seed_products(read_state)

    missing = await client.get(
        "/sales/00000000-0000-4000-8000-000000000000",
        headers=_auth(read_key),
    )
    assert missing.status_code == 404
    assert _error(missing)["code"] == "NOT_FOUND"

    unauthenticated = await client.get("/sales/00000000-0000-4000-8000-000000000000")
    assert unauthenticated.status_code == 401
