"""BE-INS-02 report API tests: totals, breakdowns, roles, ranges and empty data.

Runs against the in-memory repository in `reports_support`. Real SQL boundaries,
void exclusion, snapshot grouping and reconciliation with the sales summary are
covered by `test_reports_db.py` against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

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
from tests.reports_support import FakeReportRepository, ReportLineFact, ReportSaleFact

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.dates import IST
from app.core.db import get_session
from app.main import create_app
from app.modules.identity.dependencies import get_profile_repository
from app.modules.insights.dependencies import get_reports_repository

PIN_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
TEE_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
TOTE_ID = UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
ACCESSORIES_ID = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddddd")
APPAREL_ID = UUID("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee")


def _pin_line(quantity: int = 2) -> ReportLineFact:
    return ReportLineFact(
        product_id=PIN_ID,
        product_name="Chibi Enamel Pin",
        sku="PIN-001",
        category_id=ACCESSORIES_ID,
        category_name="Accessories",
        quantity=quantity,
        unit_price_paise=39_900,
        unit_cost_paise=18_000,
    )


def _tee_line(quantity: int = 1) -> ReportLineFact:
    return ReportLineFact(
        product_id=TEE_ID,
        product_name="Retro Tee",
        sku="TEE-001",
        category_id=APPAREL_ID,
        category_name="Apparel",
        category_active=False,
        quantity=quantity,
        unit_price_paise=12_900,
        unit_cost_paise=4_000,
    )


def _tote_line(quantity: int = 1) -> ReportLineFact:
    return ReportLineFact(
        product_id=TOTE_ID,
        product_name="Chibi Tote",
        sku="TOTE-001",
        category_id=ACCESSORIES_ID,
        category_name="Accessories",
        quantity=quantity,
        unit_price_paise=25_000,
        unit_cost_paise=10_000,
    )


@dataclass
class ReportsState:
    repository: FakeReportRepository
    profiles: FakeProfileRepository
    session: FakeSession


def _default_repository() -> FakeReportRepository:
    return FakeReportRepository(
        ReportSaleFact(
            sold_at=datetime(2026, 12, 10, 10, 0, tzinfo=IST),
            payment_method_name="UPI",
            lines=(_pin_line(), _tote_line()),
        ),
        ReportSaleFact(
            sold_at=datetime(2026, 12, 10, 18, 0, tzinfo=IST),
            payment_method_name="Cash",
            lines=(_tee_line(),),
        ),
        ReportSaleFact(
            sold_at=datetime(2026, 12, 10, 12, 0, tzinfo=IST),
            payment_method_name="UPI",
            status="void",
            lines=(_tote_line(5),),
        ),
        ReportSaleFact(
            sold_at=datetime(2026, 12, 9, 10, 0, tzinfo=IST),
            payment_method_name="UPI",
            lines=(_pin_line(1),),
        ),
        ReportSaleFact(
            sold_at=datetime(2026, 11, 20, 10, 0, tzinfo=IST),
            payment_method_name="Cash",
            lines=(_tote_line(2),),
        ),
        image_paths={PIN_ID: "products/pin.webp"},
        archived_product_ids={TEE_ID},
    )


@pytest.fixture
def reports_state() -> ReportsState:
    return ReportsState(
        repository=_default_repository(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
        session=FakeSession(),
    )


@pytest.fixture(scope="module")
def reports_key() -> LocalKey:
    return generate_rsa_key("reports-key")


@pytest.fixture
def reports_app(reports_key: LocalKey, reports_state: ReportsState) -> FastAPI:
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
        fetcher=FakeJwks(reports_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: reports_state.session
    application.dependency_overrides[get_reports_repository] = lambda: reports_state.repository
    application.dependency_overrides[get_profile_repository] = lambda: reports_state.profiles
    return application


@pytest.fixture
async def client(reports_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=reports_app, raise_app_exceptions=False)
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


async def test_summary_totals_reconcile_with_sales_definition(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/summary?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert data["range"] == {
        "from": "2026-12-10",
        "to": "2026-12-10",
        "timezone": "Asia/Kolkata",
        "comparison": {"from": "2026-12-09", "to": "2026-12-09"},
    }
    assert data["kpis"] == {
        "revenue_paise": 117_700,
        "cogs_paise": 50_000,
        "gross_profit_paise": 67_700,
        "gross_margin_pct": 57.52,
        "sales_count": 2,
        "units_sold": 4,
        "average_sale_paise": 58_850,
        "inventory_value_paise": 250_000,
        "total_products": 3,
        "available_stock_units": 17,
        "low_stock_count": 1,
        "out_of_stock_count": 1,
    }
    assert data["deltas"] == {
        "revenue_pct": 194.99,
        "cogs_pct": 177.78,
        "gross_profit_pct": 209.13,
        "units_sold_pct": 300.0,
        "sales_count_pct": 100.0,
        "previous_gross_margin_pct": 54.89,
    }


async def test_timeseries_zero_fills_and_aggregates_cogs(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/timeseries?from=2026-12-08&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["meta"] == {
        "from": "2026-12-08",
        "to": "2026-12-10",
        "timezone": "Asia/Kolkata",
        "granularity": "day",
    }
    rows = payload["data"]
    assert len(rows) == 3
    assert rows[0] == {
        "bucket": "2026-12-08",
        "revenue_paise": 0,
        "cogs_paise": 0,
        "profit_paise": 0,
        "sales_count": 0,
        "units_sold": 0,
    }
    assert rows[1] == {
        "bucket": "2026-12-09",
        "revenue_paise": 39_900,
        "cogs_paise": 18_000,
        "profit_paise": 21_900,
        "sales_count": 1,
        "units_sold": 1,
    }
    assert rows[2] == {
        "bucket": "2026-12-10",
        "revenue_paise": 117_700,
        "cogs_paise": 50_000,
        "profit_paise": 67_700,
        "sales_count": 2,
        "units_sold": 4,
    }


@pytest.mark.parametrize(
    ("from_date", "to_date", "expected"),
    [
        ("2026-11-10", "2026-12-10", "day"),
        ("2026-11-09", "2026-12-10", "week"),
        ("2026-08-03", "2026-11-30", "week"),
        ("2026-08-02", "2026-11-30", "month"),
    ],
)
async def test_auto_granularity_matches_the_31_and_120_day_rules(
    client: AsyncClient,
    reports_key: LocalKey,
    from_date: str,
    to_date: str,
    expected: str,
) -> None:
    response = await client.get(
        f"/reports/timeseries?from={from_date}&to={to_date}",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["meta"]["granularity"] == expected
    assert len(payload["data"]) > 0


async def test_explicit_month_granularity_and_week_starts_monday(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    monthly = await client.get(
        "/reports/timeseries?from=2026-12-08&to=2026-12-10&granularity=month",
        headers=_auth(reports_key),
    )
    assert monthly.status_code == 200, monthly.text
    monthly_payload = monthly.json()
    assert monthly_payload["meta"]["granularity"] == "month"
    assert monthly_payload["data"] == [
        {
            "bucket": "2026-12-01",
            "revenue_paise": 157_600,
            "cogs_paise": 68_000,
            "profit_paise": 89_600,
            "sales_count": 3,
            "units_sold": 5,
        }
    ]

    weekly = await client.get(
        "/reports/timeseries?from=2026-12-08&to=2026-12-10&granularity=week",
        headers=_auth(reports_key),
    )
    assert weekly.status_code == 200, weekly.text
    weekly_payload = weekly.json()
    assert weekly_payload["data"][0]["bucket"] == "2026-12-07"


async def test_products_sort_limit_images_and_archived_flag(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/products?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert [row["sku"] for row in rows] == ["PIN-001", "TOTE-001", "TEE-001"]
    assert rows[0]["units_sold"] == 2
    assert rows[0]["revenue_paise"] == 79_800
    assert rows[0]["cost_paise"] == 36_000
    assert rows[0]["profit_paise"] == 43_800
    assert rows[0]["margin_pct"] == 54.89
    assert rows[0]["share_pct"] == 50.0
    assert rows[0]["image_url"] == (
        "https://test-project.supabase.co/storage/v1/object/public/product-images/products/pin.webp"
    )
    tee = next(row for row in rows if row["sku"] == "TEE-001")
    assert tee["is_archived"] is True

    by_profit = await client.get(
        "/reports/products?from=2026-12-10&to=2026-12-10&sort=profit&limit=2",
        headers=_auth(reports_key),
    )
    assert by_profit.status_code == 200, by_profit.text
    profit_rows = by_profit.json()["data"]
    assert [row["sku"] for row in profit_rows] == ["PIN-001", "TOTE-001"]
    assert profit_rows[1]["profit_paise"] == 15_000


async def test_categories_keep_inactive_categories_and_share_revenue(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/categories?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert [row["name"] for row in rows] == ["Accessories", "Apparel"]
    assert rows[0]["units_sold"] == 3
    assert rows[0]["revenue_paise"] == 104_800
    assert rows[0]["profit_paise"] == 58_800
    assert rows[0]["share_pct"] == 89.04
    assert rows[1]["is_active"] is False
    assert rows[1]["share_pct"] == 10.96


async def test_payments_use_snapshotted_names_and_exclude_voids(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/payments?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert response.status_code == 200, response.text
    rows = response.json()["data"]
    assert rows == [
        {
            "payment_method_name": "UPI",
            "sales_count": 1,
            "revenue_paise": 104_800,
            "share_pct": 89.04,
        },
        {
            "payment_method_name": "Cash",
            "sales_count": 1,
            "revenue_paise": 12_900,
            "share_pct": 10.96,
        },
    ]


async def test_empty_range_returns_zeros_and_empty_arrays_not_errors(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    summary = await client.get(
        "/reports/summary?from=2025-01-01&to=2025-01-03",
        headers=_auth(reports_key),
    )
    assert summary.status_code == 200, summary.text
    kpis = summary.json()["data"]["kpis"]
    assert kpis["revenue_paise"] == 0
    assert kpis["cogs_paise"] == 0
    assert kpis["gross_profit_paise"] == 0
    assert kpis["gross_margin_pct"] is None
    assert kpis["sales_count"] == 0
    assert kpis["units_sold"] == 0
    assert kpis["average_sale_paise"] == 0
    # Inventory remains current even when the selected range has no sales.
    assert kpis["inventory_value_paise"] == 250_000
    assert summary.json()["data"]["deltas"] == {
        "revenue_pct": None,
        "cogs_pct": None,
        "gross_profit_pct": None,
        "units_sold_pct": None,
        "sales_count_pct": None,
        "previous_gross_margin_pct": None,
    }

    series = await client.get(
        "/reports/timeseries?from=2025-01-01&to=2025-01-03",
        headers=_auth(reports_key),
    )
    assert series.status_code == 200, series.text
    assert len(series.json()["data"]) == 3
    assert all(row["sales_count"] == 0 for row in series.json()["data"])

    for path, key in (
        ("/reports/products", "data"),
        ("/reports/categories", "data"),
        ("/reports/payments", "data"),
    ):
        response = await client.get(
            f"{path}?from=2025-01-01&to=2025-01-03",
            headers=_auth(reports_key),
        )
        assert response.status_code == 200, response.text
        assert response.json()[key] == []


async def test_voided_sales_are_excluded_from_every_report(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    # The voided sale contains five totes; no endpoint may count them.
    summary = await client.get(
        "/reports/summary?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert summary.status_code == 200, summary.text
    assert summary.json()["data"]["kpis"]["units_sold"] == 4

    products = await client.get(
        "/reports/products?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert products.status_code == 200, products.text
    tote = next(row for row in products.json()["data"] if row["sku"] == "TOTE-001")
    assert tote["units_sold"] == 1

    payments = await client.get(
        "/reports/payments?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert payments.status_code == 200, payments.text
    assert all(row["sales_count"] == 1 for row in payments.json()["data"])

    categories = await client.get(
        "/reports/categories?from=2026-12-10&to=2026-12-10",
        headers=_auth(reports_key),
    )
    assert categories.status_code == 200, categories.text
    assert categories.json()["data"][0]["units_sold"] == 3


@pytest.mark.parametrize(
    "path",
    [
        "/reports/summary",
        "/reports/timeseries",
        "/reports/products",
        "/reports/categories",
        "/reports/payments",
    ],
)
async def test_staff_gets_403_on_every_report(
    client: AsyncClient,
    reports_key: LocalKey,
    path: str,
) -> None:
    response = await client.get(path, headers=_auth(reports_key, "staff"))
    assert response.status_code == 403, response.text
    error = _error(response)
    assert error["code"] == "FORBIDDEN"


async def test_range_limits_and_invalid_filters(
    client: AsyncClient,
    reports_key: LocalKey,
) -> None:
    too_large = await client.get(
        "/reports/summary?from=2024-01-01&to=2026-01-01",
        headers=_auth(reports_key),
    )
    assert too_large.status_code == 422, too_large.text
    assert _error(too_large)["code"] == "RANGE_TOO_LARGE"

    boundary = await client.get(
        "/reports/summary?from=2024-01-02&to=2026-01-01",
        headers=_auth(reports_key),
    )
    assert boundary.status_code == 200, boundary.text

    reversed_range = await client.get(
        "/reports/summary?from=2026-12-10&to=2026-12-09",
        headers=_auth(reports_key),
    )
    assert reversed_range.status_code == 422, reversed_range.text
    assert _error(reversed_range)["code"] == "INVALID_FILTER"

    bad_sort = await client.get(
        "/reports/products?sort=cost",
        headers=_auth(reports_key),
    )
    assert bad_sort.status_code == 422, bad_sort.text
    assert _error(bad_sort)["code"] == "INVALID_SORT"

    bad_granularity = await client.get(
        "/reports/timeseries?granularity=year",
        headers=_auth(reports_key),
    )
    assert bad_granularity.status_code == 422, bad_granularity.text
    assert _error(bad_granularity)["code"] == "INVALID_FILTER"

    bad_limit = await client.get(
        "/reports/products?limit=0",
        headers=_auth(reports_key),
    )
    assert bad_limit.status_code == 422, bad_limit.text
    assert _error(bad_limit)["code"] == "VALIDATION_ERROR"
