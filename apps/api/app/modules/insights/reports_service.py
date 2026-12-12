"""Reports service: Owner-only financial summaries, series and breakdowns.

The service owns the business rules that do not belong in SQL: the default
30-day range, the 731-day limit, the preceding comparison range, delta maths, the
auto day/week/month granularity, zero-filling and share percentages. Voided sales
are excluded by the repository; this layer never widens that filter.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from typing import cast

from app.core.auth import CurrentUser
from app.core.dates import ist_day_end_exclusive, ist_day_start
from app.core.errors import ApiError
from app.core.permissions import require_permission
from app.modules.insights.models import DashboardRangeRecord
from app.modules.insights.reports_models import (
    ReportCategoriesData,
    ReportCategoryRecord,
    ReportDeltasRecord,
    ReportGranularity,
    ReportPaymentRecord,
    ReportPaymentsData,
    ReportProductRecord,
    ReportProductsData,
    ReportSort,
    ReportsRepository,
    ReportSummaryData,
    ReportTimeseriesData,
    ReportTrendBucketRecord,
)
from app.modules.insights.service import (
    comparison_range,
    dashboard_granularity,
    gross_margin_pct,
    iter_trend_buckets,
    resolve_dashboard_range,
)

MAX_REPORT_LIMIT = 50
DEFAULT_REPORT_LIMIT = 10
DEFAULT_REPORT_SORT: ReportSort = "units"
VALID_REPORT_SORTS: frozenset[str] = frozenset({"units", "revenue", "profit"})
VALID_GRANULARITIES: frozenset[str] = frozenset({"day", "week", "month"})
LOW_STOCK_SUMMARY_LIMIT = 0


class ReportsService:
    """Application service for Owner-only financial reports."""

    def __init__(self, repository: ReportsRepository) -> None:
        self._repository = repository

    async def get_summary(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
    ) -> ReportSummaryData:
        """Summary KPIs that reconcile with the dashboard and sales summary."""
        require_permission(user, "reports.view")
        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)

        current = await self._repository.range_metrics(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        inventory = await self._repository.inventory_snapshot(
            low_stock_limit=LOW_STOCK_SUMMARY_LIMIT
        )
        previous_range = comparison_range(resolved_from, resolved_to)
        previous = await self._repository.range_metrics(
            start_utc=ist_day_start(previous_range.from_date),
            end_utc=ist_day_end_exclusive(previous_range.to_date),
        )
        deltas = ReportDeltasRecord(
            revenue_pct=_delta(current.revenue_paise, previous.revenue_paise),
            cogs_pct=_delta(current.cogs_paise, previous.cogs_paise),
            gross_profit_pct=_delta(current.gross_profit_paise, previous.gross_profit_paise),
            units_sold_pct=_delta(current.units_sold, previous.units_sold),
            sales_count_pct=_delta(current.sales_count, previous.sales_count),
            previous_gross_margin_pct=gross_margin_pct(previous),
        )
        return ReportSummaryData(
            range=DashboardRangeRecord(
                from_date=resolved_from,
                to_date=resolved_to,
                comparison=previous_range,
            ),
            current=current,
            inventory=inventory,
            previous=previous,
            deltas=deltas,
        )

    async def get_timeseries(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
        granularity: str | None,
    ) -> ReportTimeseriesData:
        """Zero-filled revenue/COGS/profit buckets with the auto rule when omitted."""
        require_permission(user, "reports.view")
        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)
        resolved_granularity = _resolve_granularity(
            granularity,
            from_date=resolved_from,
            to_date=resolved_to,
        )

        rows = await self._repository.trend(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
            granularity=resolved_granularity,
        )
        filled = _fill_report_trend(
            rows,
            from_date=resolved_from,
            to_date=resolved_to,
            granularity=resolved_granularity,
        )
        return ReportTimeseriesData(
            from_date=resolved_from,
            to_date=resolved_to,
            granularity=resolved_granularity,
            buckets=filled,
        )

    async def get_products(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
        sort: str,
        limit: int,
    ) -> ReportProductsData:
        """Top products by units, revenue or profit for the range."""
        require_permission(user, "reports.view")
        resolved_sort = _resolve_sort(sort)
        resolved_limit = _resolve_limit(limit)
        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)

        current = await self._repository.range_metrics(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        rows = await self._repository.products(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
            sort=resolved_sort,
            limit=resolved_limit,
        )
        return ReportProductsData(sort=resolved_sort, current=current, rows=rows)

    async def get_categories(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
    ) -> ReportCategoriesData:
        """Category totals for the range, including inactive categories with sales."""
        require_permission(user, "reports.view")
        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)

        current = await self._repository.range_metrics(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        rows = await self._repository.categories(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        return ReportCategoriesData(current=current, rows=rows)

    async def get_payments(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
    ) -> ReportPaymentsData:
        """Payment totals grouped by the snapshotted method name."""
        require_permission(user, "reports.view")
        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)

        current = await self._repository.range_metrics(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        rows = await self._repository.payments(
            start_utc=ist_day_start(resolved_from),
            end_utc=ist_day_end_exclusive(resolved_to),
        )
        return ReportPaymentsData(current=current, rows=rows)


def report_share_pct(value: int, total: int) -> float | None:
    """Share of a range total; null when the denominator is zero."""
    if total == 0:
        return None
    return round(value / total * 100, 2)


def product_share_pct(record: ReportProductRecord, data: ReportProductsData) -> float | None:
    """Share of the selected sort metric across the whole range, not just the page."""
    if data.sort == "units":
        return report_share_pct(record.units_sold, data.current.units_sold)
    if data.sort == "revenue":
        return report_share_pct(record.revenue_paise, data.current.revenue_paise)
    return report_share_pct(record.profit_paise, data.current.gross_profit_paise)


def category_share_pct(record: ReportCategoryRecord, total_revenue: int) -> float | None:
    return report_share_pct(record.revenue_paise, total_revenue)


def payment_share_pct(record: ReportPaymentRecord, total_revenue: int) -> float | None:
    return report_share_pct(record.revenue_paise, total_revenue)


def _resolve_sort(value: str) -> ReportSort:
    normalized = value.strip().lower()
    if normalized not in VALID_REPORT_SORTS:
        raise ApiError("INVALID_SORT", "Unsupported sort value.")
    return cast(ReportSort, normalized)


def _resolve_limit(value: int) -> int:
    if not 1 <= value <= MAX_REPORT_LIMIT:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Choose a limit between 1 and {MAX_REPORT_LIMIT}.",
        )
    return value


def _resolve_granularity(
    value: str | None,
    *,
    from_date: date,
    to_date: date,
) -> ReportGranularity:
    if value is None:
        return dashboard_granularity(from_date, to_date)
    normalized = value.strip().lower()
    if normalized not in VALID_GRANULARITIES:
        raise ApiError("INVALID_FILTER", "Unsupported granularity value.")
    return cast(ReportGranularity, normalized)


def _fill_report_trend(
    rows: Sequence[ReportTrendBucketRecord],
    *,
    from_date: date,
    to_date: date,
    granularity: ReportGranularity,
) -> list[ReportTrendBucketRecord]:
    """Zero-fill every bucket so charts never skip a date."""
    by_bucket = {row.bucket: row for row in rows}
    return [
        by_bucket.get(
            bucket,
            ReportTrendBucketRecord(
                bucket=bucket,
                revenue_paise=0,
                cogs_paise=0,
                profit_paise=0,
                sales_count=0,
                units_sold=0,
            ),
        )
        for bucket in iter_trend_buckets(from_date, to_date, granularity)
    ]


def _delta(current: int, previous: int) -> float | None:
    """Percentage change; null when the previous value is zero."""
    if previous == 0:
        return None
    return round((current - previous) / previous * 100, 2)


__all__ = [
    "DEFAULT_REPORT_LIMIT",
    "DEFAULT_REPORT_SORT",
    "MAX_REPORT_LIMIT",
    "ReportsService",
    "category_share_pct",
    "payment_share_pct",
    "product_share_pct",
    "report_share_pct",
]
