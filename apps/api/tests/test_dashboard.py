"""BE-INS-01 dashboard API tests: payload variants, boundaries, voids and deltas.

Runs against the in-memory repository in `dashboard_support`. Real SQL date
boundaries, void exclusion, inventory snapshots and best-seller grouping are
covered by `test_dashboard_db.py` against the disposable local PostgreSQL 18
cluster.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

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
from tests.catalog_support import FakeSession
from tests.dashboard_support import (
    FakeDashboardRepository,
    SaleFact,
    make_best_seller,
    make_inventory_snapshot,
    make_low_stock_item,
)

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.identity.dependencies import get_profile_repository
from app.modules.insights.dependencies import get_dashboard_repository

MONEY_TOKENS = (
    "revenue",
    "cogs",
    "profit",
    "margin",
    "inventory_value",
    "average_sale",
    "total_paise",
    "deltas",
)


@dataclass
class DashboardState:
    repository: FakeDashboardRepository
    profiles: FakeProfileRepository
    session: FakeSession


@pytest.fixture(scope="module")
def dashboard_key() -> LocalKey:
    return generate_rsa_key("dashboard-key")


def _default_repository(*sales: SaleFact, **overrides: Any) -> FakeDashboardRepository:
    inventory = make_inventory_snapshot(
        low_stock_items=(
            make_low_stock_item(
                name="Chibi Enamel Pin",
                sku="PIN-001",
                stock_quantity=2,
                image_path="products/pin.webp",
            ),
            make_low_stock_item(
                name="Sold Out Sticker",
                sku="STK-001",
                stock_quantity=0,
            ),
        )
    )
    values: dict[str, Any] = {
        "inventory": inventory,
        "best_sellers": (
            make_best_seller(
                name="Chibi Enamel Pin",
                sku="PIN-001",
                units_sold=8,
                revenue_paise=31_920,
                profit_paise=17_520,
                image_path="products/pin.webp",
            ),
            make_best_seller(
                name="Retro Tee",
                sku="TEE-001",
                units_sold=4,
                revenue_paise=51_600,
                profit_paise=35_600,
            ),
        ),
    }
    values.update(overrides)
    return FakeDashboardRepository(*sales, **values)


@pytest.fixture
def dashboard_state() -> DashboardState:
    return DashboardState(
        repository=_default_repository(
            SaleFact(
                sold_at=datetime(2026, 11, 10, 10, 0, tzinfo=UTC),
                total_paise=10_000,
                total_cost_paise=4_000,
                units_sold=2,
                sale_code="RC-000001",
                customer_name="Prior Buyer",
            ),
            SaleFact(
                sold_at=datetime(2026, 12, 10, 10, 0, tzinfo=UTC),
                total_paise=30_000,
                total_cost_paise=10_000,
                units_sold=3,
                sale_code="RC-000002",
                customer_name="Current Buyer",
            ),
        ),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
        session=FakeSession(),
    )


@pytest.fixture
def dashboard_app(dashboard_key: LocalKey, dashboard_state: DashboardState) -> FastAPI:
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
        fetcher=FakeJwks(dashboard_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: dashboard_state.session
    application.dependency_overrides[get_dashboard_repository] = lambda: dashboard_state.repository
    application.dependency_overrides[get_profile_repository] = lambda: dashboard_state.profiles
    return application


@pytest.fixture
async def client(dashboard_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=dashboard_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


@pytest.fixture(autouse=True)
def _frozen_now(monkeypatch: pytest.MonkeyPatch) -> None:
    fixed = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.insights.service.utcnow", lambda: fixed)


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _keys(value: Any) -> set[str]:
    found: set[str] = set()
    if isinstance(value, dict):
        for key, child in value.items():
            found.add(str(key))
            found.update(_keys(child))
    elif isinstance(value, list):
        for child in value:
            found.update(_keys(child))
    return found


async def test_owner_payload_has_financials_comparison_and_zero_filled_trend(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    response = await client.get("/dashboard", headers=_auth(dashboard_key))
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert data["range"] == {
        "from": "2026-11-12",
        "to": "2026-12-11",
        "timezone": "Asia/Kolkata",
        "comparison": {"from": "2026-10-13", "to": "2026-11-11"},
    }
    assert data["kpis"] == {
        "revenue_paise": 30_000,
        "cogs_paise": 10_000,
        "gross_profit_paise": 20_000,
        "gross_margin_pct": 66.67,
        "inventory_value_paise": 250_000,
        "total_products": 3,
        "available_stock_units": 17,
        "units_sold": 3,
        "sales_count": 1,
        "average_sale_paise": 30_000,
        "low_stock_count": 1,
        "out_of_stock_count": 1,
    }
    assert data["deltas"] == {
        "revenue_pct": 200.0,
        "gross_profit_pct": 233.33,
        "units_sold_pct": 50.0,
        "sales_count_pct": 0.0,
    }

    # 30 one-day buckets are zero-filled across the whole range.
    assert len(data["sales_trend"]) == 30
    populated = [row for row in data["sales_trend"] if row["sales_count"]]
    assert populated == [
        {
            "bucket": "2026-12-10",
            "revenue_paise": 30_000,
            "profit_paise": 20_000,
            "units_sold": 3,
            "sales_count": 1,
        }
    ]

    assert data["low_stock"]["total"] == 2
    assert [item["stock_status"] for item in data["low_stock"]["items"]] == ["low", "out"]
    assert data["low_stock"]["items"][0]["image_url"] == (
        "https://test-project.supabase.co/storage/v1/object/public/product-images/products/pin.webp"
    )
    assert [row["sale_code"] for row in data["recent_sales"]] == ["RC-000002", "RC-000001"]
    assert data["best_sellers"][0]["units_sold"] == 8
    assert data["best_sellers"][0]["revenue_paise"] == 31_920


async def test_staff_payload_omits_every_money_field(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    response = await client.get("/dashboard", headers=_auth(dashboard_key, "staff"))
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert set(data["kpis"]) == {
        "total_products",
        "available_stock_units",
        "units_sold",
        "sales_count",
        "low_stock_count",
        "out_of_stock_count",
    }
    assert "deltas" not in data
    assert data["range"]["comparison"] is None
    assert set(data["sales_trend"][0]) == {"bucket", "units_sold", "sales_count"}
    assert all("total_paise" not in row for row in data["recent_sales"])
    assert all(
        set(row) == {"product_id", "name", "sku", "image_url", "units_sold"}
        for row in data["best_sellers"]
    )

    keys = _keys(data)
    for token in MONEY_TOKENS:
        assert all(token not in key for key in keys), (token, sorted(keys))


async def test_empty_range_returns_zeros_and_nulls_not_errors(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    response = await client.get(
        "/dashboard?from=2025-01-01&to=2025-01-03",
        headers=_auth(dashboard_key),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert data["kpis"]["revenue_paise"] == 0
    assert data["kpis"]["gross_profit_paise"] == 0
    assert data["kpis"]["gross_margin_pct"] is None
    assert data["kpis"]["sales_count"] == 0
    assert data["kpis"]["units_sold"] == 0
    assert data["kpis"]["average_sale_paise"] == 0
    assert len(data["sales_trend"]) == 3
    assert all(row["sales_count"] == 0 for row in data["sales_trend"])
    assert data["best_sellers"] == []
    # Recent sales are the latest completed sales regardless of the selected range.
    assert [row["sale_code"] for row in data["recent_sales"]] == ["RC-000002", "RC-000001"]
    # Inventory is current even when the selected range has no sales.
    assert data["kpis"]["inventory_value_paise"] == 250_000
    assert data["kpis"]["total_products"] == 3
    assert data["low_stock"]["total"] == 2


async def test_comparison_is_null_when_disabled_or_previous_has_no_sales(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    disabled = await client.get(
        "/dashboard?from=2026-12-01&to=2026-12-11&compare=false",
        headers=_auth(dashboard_key),
    )
    assert disabled.status_code == 200, disabled.text
    disabled_data = disabled.json()["data"]
    assert disabled_data["range"]["comparison"] is None
    assert disabled_data["deltas"] is None

    # The current range has a sale but the preceding equal range has none.
    empty_previous = await client.get(
        "/dashboard?from=2026-12-01&to=2026-12-11",
        headers=_auth(dashboard_key),
    )
    assert empty_previous.status_code == 200, empty_previous.text
    data = empty_previous.json()["data"]
    assert data["range"]["comparison"] == {"from": "2026-11-20", "to": "2026-11-30"}
    assert data["deltas"] == {
        "revenue_pct": None,
        "gross_profit_pct": None,
        "units_sold_pct": None,
        "sales_count_pct": None,
    }


async def test_staff_ignores_compare(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    response = await client.get(
        "/dashboard?from=2026-12-01&to=2026-12-11&compare=true",
        headers=_auth(dashboard_key, "staff"),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["range"]["comparison"] is None
    assert "deltas" not in data


async def test_ist_inclusive_boundaries_use_0015_and_2345(
    client: AsyncClient,
    dashboard_key: LocalKey,
    dashboard_state: DashboardState,
) -> None:
    dashboard_state.repository.sales = [
        SaleFact(
            sold_at=datetime(2026, 12, 9, 18, 45, tzinfo=UTC),  # 2026-12-10 00:15 IST
            total_paise=11_000,
            total_cost_paise=5_000,
            units_sold=1,
            sale_code="RC-000101",
        ),
        SaleFact(
            sold_at=datetime(2026, 12, 10, 18, 15, tzinfo=UTC),  # 2026-12-10 23:45 IST
            total_paise=13_000,
            total_cost_paise=6_000,
            units_sold=2,
            sale_code="RC-000102",
        ),
        SaleFact(
            sold_at=datetime(2026, 12, 10, 18, 30, tzinfo=UTC),  # 2026-12-11 00:00 IST
            total_paise=99_000,
            total_cost_paise=1_000,
            units_sold=9,
            sale_code="RC-000103",
        ),
    ]

    response = await client.get(
        "/dashboard?from=2026-12-10&to=2026-12-10&compare=false",
        headers=_auth(dashboard_key),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert data["kpis"]["revenue_paise"] == 24_000
    assert data["kpis"]["sales_count"] == 2
    assert data["kpis"]["units_sold"] == 3
    assert len(data["sales_trend"]) == 1
    assert data["sales_trend"][0]["revenue_paise"] == 24_000
    assert [row["sale_code"] for row in data["recent_sales"]] == [
        "RC-000103",
        "RC-000102",
        "RC-000101",
    ]


async def test_voided_sales_do_not_reach_any_aggregate(
    client: AsyncClient,
    dashboard_key: LocalKey,
    dashboard_state: DashboardState,
) -> None:
    dashboard_state.repository.sales = [
        SaleFact(
            sold_at=datetime(2026, 12, 10, 10, 0, tzinfo=UTC),
            total_paise=30_000,
            total_cost_paise=10_000,
            units_sold=3,
            sale_code="RC-000201",
        ),
        SaleFact(
            sold_at=datetime(2026, 12, 10, 11, 0, tzinfo=UTC),
            total_paise=70_000,
            total_cost_paise=20_000,
            units_sold=7,
            status="void",
            sale_code="RC-000202",
        ),
    ]

    response = await client.get(
        "/dashboard?from=2026-12-10&to=2026-12-10&compare=false",
        headers=_auth(dashboard_key),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert data["kpis"]["revenue_paise"] == 30_000
    assert data["kpis"]["sales_count"] == 1
    assert data["kpis"]["units_sold"] == 3
    assert [row["sale_code"] for row in data["recent_sales"]] == ["RC-000201"]
    assert data["sales_trend"][0]["revenue_paise"] == 30_000


async def test_inventory_metrics_are_current_not_range_filtered(
    client: AsyncClient,
    dashboard_key: LocalKey,
    dashboard_state: DashboardState,
) -> None:
    first = await client.get(
        "/dashboard?from=2026-12-10&to=2026-12-10&compare=false",
        headers=_auth(dashboard_key),
    )
    second = await client.get(
        "/dashboard?from=2025-01-01&to=2025-01-03&compare=false",
        headers=_auth(dashboard_key),
    )
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text

    first_kpis = first.json()["data"]["kpis"]
    second_kpis = second.json()["data"]["kpis"]
    for key in (
        "inventory_value_paise",
        "total_products",
        "available_stock_units",
        "low_stock_count",
        "out_of_stock_count",
    ):
        assert first_kpis[key] == second_kpis[key], key
    assert first.json()["data"]["low_stock"] == second.json()["data"]["low_stock"]
    assert dashboard_state.repository.calls.count("inventory_snapshot") == 2


async def test_trend_zero_fills_day_week_and_month_buckets(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    day = await client.get(
        "/dashboard?from=2026-12-01&to=2026-12-05&compare=false",
        headers=_auth(dashboard_key),
    )
    day_rows = day.json()["data"]["sales_trend"]
    assert [row["bucket"] for row in day_rows] == [
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
        "2026-12-05",
    ]

    week = await client.get(
        "/dashboard?from=2026-10-01&to=2026-12-31&compare=false",
        headers=_auth(dashboard_key),
    )
    week_rows = week.json()["data"]["sales_trend"]
    assert week_rows[0]["bucket"] == "2026-09-28"  # Monday containing 1 October
    assert week_rows[-1]["bucket"] == "2026-12-28"
    assert len(week_rows) == 14

    month = await client.get(
        "/dashboard?from=2026-01-15&to=2026-12-15&compare=false",
        headers=_auth(dashboard_key),
    )
    month_rows = month.json()["data"]["sales_trend"]
    assert [row["bucket"] for row in month_rows] == [
        "2026-01-01",
        "2026-02-01",
        "2026-03-01",
        "2026-04-01",
        "2026-05-01",
        "2026-06-01",
        "2026-07-01",
        "2026-08-01",
        "2026-09-01",
        "2026-10-01",
        "2026-11-01",
        "2026-12-01",
    ]


async def test_range_validation_and_auth(
    client: AsyncClient,
    dashboard_key: LocalKey,
) -> None:
    inverted = await client.get(
        "/dashboard?from=2026-12-10&to=2026-12-09",
        headers=_auth(dashboard_key),
    )
    assert inverted.status_code == 422
    assert _error(inverted)["code"] == "INVALID_FILTER"

    too_large = await client.get(
        "/dashboard?from=2020-01-01&to=2022-01-02",
        headers=_auth(dashboard_key),
    )
    assert too_large.status_code == 422
    assert _error(too_large)["code"] == "RANGE_TOO_LARGE"

    unauthenticated = await client.get("/dashboard")
    assert unauthenticated.status_code == 401
    assert _error(unauthenticated)["code"] == "UNAUTHENTICATED"
