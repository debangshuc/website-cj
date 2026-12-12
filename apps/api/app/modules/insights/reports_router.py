"""Owner-only financial reports (06-api-contract.md §11).

All five endpoints resolve inclusive IST `from`/`to` dates with the 731-day limit,
default to the last 30 days, exclude voided sales and return zeros or empty arrays
for a range without sales. `reports.view` is an Owner-only permission, so Staff
receives `403 FORBIDDEN` before any query runs.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, cast

from fastapi import APIRouter, Query, Request

from app.core.config import Settings
from app.modules.identity.dependencies import CurrentUserDep
from app.modules.insights.dependencies import ReportsServiceDep
from app.modules.insights.reports_schemas import (
    ReportCategoryEnvelope,
    ReportPaymentEnvelope,
    ReportProductEnvelope,
    ReportSummaryEnvelope,
    ReportTimeseriesEnvelope,
    report_categories,
    report_payments,
    report_products,
    report_summary,
    report_timeseries,
)
from app.modules.insights.reports_service import (
    DEFAULT_REPORT_LIMIT,
    MAX_REPORT_LIMIT,
    category_share_pct,
    payment_share_pct,
    product_share_pct,
)

router = APIRouter(prefix="/reports", tags=["reports"])


def _settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def _image_base_url(request: Request) -> str | None:
    settings = _settings(request)
    base = settings.supabase_url.strip().rstrip("/")
    if not base:
        return None
    return f"{base}/storage/v1/object/public/{settings.storage_bucket}"


@router.get(
    "/summary",
    response_model=ReportSummaryEnvelope,
    summary="Financial summary for the selected IST range (Owner only)",
)
async def get_report_summary(
    user: CurrentUserDep,
    service: ReportsServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
) -> ReportSummaryEnvelope:
    data = await service.get_summary(user, from_date=from_date, to_date=to_date)
    return ReportSummaryEnvelope(data=report_summary(data))


@router.get(
    "/timeseries",
    response_model=ReportTimeseriesEnvelope,
    summary="Zero-filled revenue/COGS/profit buckets (Owner only)",
)
async def get_report_timeseries(
    user: CurrentUserDep,
    service: ReportsServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
    granularity: Annotated[
        str | None,
        Query(description="day, week or month; omitted uses the auto rule"),
    ] = None,
) -> ReportTimeseriesEnvelope:
    data = await service.get_timeseries(
        user,
        from_date=from_date,
        to_date=to_date,
        granularity=granularity,
    )
    return report_timeseries(data)


@router.get(
    "/products",
    response_model=ReportProductEnvelope,
    summary="Top products by units, revenue or profit (Owner only)",
)
async def get_report_products(
    request: Request,
    user: CurrentUserDep,
    service: ReportsServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
    sort: Annotated[
        str,
        Query(description="units, revenue or profit"),
    ] = "units",
    limit: Annotated[
        int,
        Query(ge=1, le=MAX_REPORT_LIMIT, description="1-50, default 10"),
    ] = DEFAULT_REPORT_LIMIT,
) -> ReportProductEnvelope:
    data = await service.get_products(
        user,
        from_date=from_date,
        to_date=to_date,
        sort=sort,
        limit=limit,
    )
    return report_products(
        data,
        image_base_url=_image_base_url(request),
        shares=[product_share_pct(record, data) for record in data.rows],
    )


@router.get(
    "/categories",
    response_model=ReportCategoryEnvelope,
    summary="Revenue, units, profit and share per category (Owner only)",
)
async def get_report_categories(
    user: CurrentUserDep,
    service: ReportsServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
) -> ReportCategoryEnvelope:
    data = await service.get_categories(user, from_date=from_date, to_date=to_date)
    return report_categories(
        data,
        shares=[category_share_pct(record, data.current.revenue_paise) for record in data.rows],
    )


@router.get(
    "/payments",
    response_model=ReportPaymentEnvelope,
    summary="Sales count, revenue and share per snapshotted payment method (Owner only)",
)
async def get_report_payments(
    user: CurrentUserDep,
    service: ReportsServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
) -> ReportPaymentEnvelope:
    data = await service.get_payments(user, from_date=from_date, to_date=to_date)
    return report_payments(
        data,
        shares=[payment_share_pct(record, data.current.revenue_paise) for record in data.rows],
    )
