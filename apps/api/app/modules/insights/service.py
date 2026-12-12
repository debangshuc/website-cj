"""Dashboard aggregate service: IST ranges, comparisons and zero-filled trend.

The service owns business rules that do not belong in SQL: the default 30-day
range, the 731-day limit, the immediately preceding comparison range, delta maths,
the auto day/week/month granularity and filling empty trend buckets with zero.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

from app.core.auth import CurrentUser
from app.core.dates import inclusive_day_count, ist_day_end_exclusive, ist_day_start, ist_today
from app.core.errors import ApiError
from app.core.permissions import require_permission
from app.modules.insights.models import (
    ComparisonRangeRecord,
    DashboardData,
    DashboardDeltasRecord,
    DashboardGranularity,
    DashboardRangeRecord,
    DashboardRepository,
    RangeMetricsRecord,
    TrendBucketRecord,
)

DEFAULT_DASHBOARD_RANGE_DAYS = 30
MAX_DASHBOARD_RANGE_DAYS = 731
RECENT_SALES_LIMIT = 5
BEST_SELLERS_LIMIT = 5
LOW_STOCK_LIMIT = 5

_DAY_GRANULARITY_MAX_DAYS = 31
_WEEK_GRANULARITY_MAX_DAYS = 120


def utcnow() -> datetime:
    """Current UTC time; tests monkeypatch this for deterministic default ranges."""
    return datetime.now(UTC)


def resolve_dashboard_range(
    from_date: date | None,
    to_date: date | None,
    *,
    now: datetime | None = None,
) -> tuple[date, date]:
    """Resolve the inclusive IST range, matching the sales endpoints' limits."""
    today = ist_today(now or utcnow())
    resolved_to = to_date if to_date is not None else today
    resolved_from = (
        from_date
        if from_date is not None
        else resolved_to - timedelta(days=DEFAULT_DASHBOARD_RANGE_DAYS - 1)
    )
    if resolved_from > resolved_to:
        raise ApiError("INVALID_FILTER", "Choose a valid date range.")
    if inclusive_day_count(resolved_from, resolved_to) > MAX_DASHBOARD_RANGE_DAYS:
        raise ApiError("RANGE_TOO_LARGE", "Choose a range of 731 days or fewer.")
    return resolved_from, resolved_to


def comparison_range(from_date: date, to_date: date) -> ComparisonRangeRecord:
    """The immediately preceding range of equal day length (05-data-model.md §6.1)."""
    day_count = inclusive_day_count(from_date, to_date)
    comparison_to = from_date - timedelta(days=1)
    comparison_from = comparison_to - timedelta(days=day_count - 1)
    return ComparisonRangeRecord(from_date=comparison_from, to_date=comparison_to)


def dashboard_granularity(from_date: date, to_date: date) -> DashboardGranularity:
    """Auto granularity: <=31 days day, <=120 days week, otherwise month."""
    day_count = inclusive_day_count(from_date, to_date)
    if day_count <= _DAY_GRANULARITY_MAX_DAYS:
        return "day"
    if day_count <= _WEEK_GRANULARITY_MAX_DAYS:
        return "week"
    return "month"


def iter_trend_buckets(
    from_date: date,
    to_date: date,
    granularity: DashboardGranularity,
) -> list[date]:
    """Every bucket start that intersects the inclusive range, in order."""
    if granularity == "day":
        return [
            from_date + timedelta(days=offset)
            for offset in range(inclusive_day_count(from_date, to_date))
        ]

    if granularity == "week":
        first = from_date - timedelta(days=from_date.weekday())
        buckets: list[date] = []
        current = first
        while current <= to_date:
            buckets.append(current)
            current += timedelta(days=7)
        return buckets

    current = from_date.replace(day=1)
    buckets = []
    while current <= to_date:
        buckets.append(current)
        current = _next_month(current)
    return buckets


def fill_trend(
    rows: Sequence[TrendBucketRecord],
    *,
    from_date: date,
    to_date: date,
    granularity: DashboardGranularity,
) -> list[TrendBucketRecord]:
    """Zero-fill every bucket so charts never skip a date."""
    by_bucket = {row.bucket: row for row in rows}
    return [
        by_bucket.get(
            bucket,
            TrendBucketRecord(
                bucket=bucket,
                revenue_paise=0,
                profit_paise=0,
                units_sold=0,
                sales_count=0,
            ),
        )
        for bucket in iter_trend_buckets(from_date, to_date, granularity)
    ]


class DashboardService:
    """Application service for the role-aware dashboard payload."""

    def __init__(self, repository: DashboardRepository) -> None:
        self._repository = repository

    async def get_dashboard(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
        compare: bool | None,
    ) -> DashboardData:
        require_permission(user, "dashboard.view")

        resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)
        with_comparison = user.is_owner and compare is not False
        resolved_comparison = (
            comparison_range(resolved_from, resolved_to) if with_comparison else None
        )

        start_utc = ist_day_start(resolved_from)
        end_utc = ist_day_end_exclusive(resolved_to)
        current = await self._repository.range_metrics(start_utc=start_utc, end_utc=end_utc)
        inventory = await self._repository.inventory_snapshot(low_stock_limit=LOW_STOCK_LIMIT)
        granularity = dashboard_granularity(resolved_from, resolved_to)
        trend = fill_trend(
            await self._repository.trend(
                start_utc=start_utc,
                end_utc=end_utc,
                granularity=granularity,
            ),
            from_date=resolved_from,
            to_date=resolved_to,
            granularity=granularity,
        )
        recent = await self._repository.recent_sales(limit=RECENT_SALES_LIMIT)
        best = await self._repository.best_sellers(
            start_utc=start_utc,
            end_utc=end_utc,
            limit=BEST_SELLERS_LIMIT,
        )

        previous: RangeMetricsRecord | None = None
        deltas: DashboardDeltasRecord | None = None
        if resolved_comparison is not None:
            previous = await self._repository.range_metrics(
                start_utc=ist_day_start(resolved_comparison.from_date),
                end_utc=ist_day_end_exclusive(resolved_comparison.to_date),
            )
            deltas = _deltas(current, previous)

        return DashboardData(
            range=DashboardRangeRecord(
                from_date=resolved_from,
                to_date=resolved_to,
                comparison=resolved_comparison,
            ),
            current=current,
            inventory=inventory,
            trend=trend,
            recent_sales=recent,
            best_sellers=best,
            previous=previous,
            deltas=deltas,
        )


def _deltas(
    current: RangeMetricsRecord,
    previous: RangeMetricsRecord,
) -> DashboardDeltasRecord:
    return DashboardDeltasRecord(
        revenue_pct=_delta(current.revenue_paise, previous.revenue_paise),
        gross_profit_pct=_delta(current.gross_profit_paise, previous.gross_profit_paise),
        units_sold_pct=_delta(current.units_sold, previous.units_sold),
        sales_count_pct=_delta(current.sales_count, previous.sales_count),
    )


def _delta(current: int, previous: int) -> float | None:
    """Percentage change; null when the previous value is zero (AC-37)."""
    if previous == 0:
        return None
    return round((current - previous) / previous * 100, 2)


def _next_month(value: date) -> date:
    if value.month == 12:
        return date(value.year + 1, 1, 1)
    return date(value.year, value.month + 1, 1)


def gross_margin_pct(current: RangeMetricsRecord) -> float | None:
    """Gross profit / revenue as a percentage, or null when revenue is zero."""
    if current.revenue_paise == 0:
        return None
    return round(current.gross_profit_paise / current.revenue_paise * 100, 2)


def average_sale_paise(current: RangeMetricsRecord) -> int:
    """Integer paise average; zero when there are no sales."""
    if current.sales_count == 0:
        return 0
    return current.revenue_paise // current.sales_count


__all__ = [
    "BEST_SELLERS_LIMIT",
    "DEFAULT_DASHBOARD_RANGE_DAYS",
    "LOW_STOCK_LIMIT",
    "MAX_DASHBOARD_RANGE_DAYS",
    "RECENT_SALES_LIMIT",
    "DashboardService",
    "average_sale_paise",
    "comparison_range",
    "dashboard_granularity",
    "fill_trend",
    "gross_margin_pct",
    "iter_trend_buckets",
    "resolve_dashboard_range",
    "utcnow",
]
