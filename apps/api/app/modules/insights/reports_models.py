"""Domain records and repository interface for financial reports.

`insights` owns no tables. The report repository reads the sales, product and
category ledgers; `ReportsService` owns date-range resolution, comparison deltas,
auto granularity and zero-filled buckets. Every financial query filters
`sales.status = 'completed'`, so voided sales never contribute (05-data-model.md §6).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal, Protocol
from uuid import UUID

from app.modules.insights.models import (
    DashboardGranularity,
    DashboardRangeRecord,
    InventorySnapshotRecord,
    RangeMetricsRecord,
)

ReportSort = Literal["units", "revenue", "profit"]
ReportGranularity = DashboardGranularity


@dataclass(frozen=True, slots=True)
class ReportTrendBucketRecord:
    """One non-empty report bucket; the service zero-fills the gaps."""

    bucket: date
    revenue_paise: int
    cogs_paise: int
    profit_paise: int
    sales_count: int
    units_sold: int


@dataclass(frozen=True, slots=True)
class ReportProductRecord:
    """A product aggregated from range-filtered sale-line snapshots."""

    product_id: UUID
    name: str
    sku: str
    image_path: str | None
    is_archived: bool
    units_sold: int
    revenue_paise: int
    cost_paise: int
    profit_paise: int

    @property
    def margin_pct(self) -> float | None:
        """Line-level profit / revenue; null when the product has no revenue."""
        if self.revenue_paise == 0:
            return None
        return round(self.profit_paise / self.revenue_paise * 100, 2)


@dataclass(frozen=True, slots=True)
class ReportCategoryRecord:
    """Category totals for the range; inactive categories still appear."""

    category_id: UUID
    name: str
    is_active: bool
    units_sold: int
    revenue_paise: int
    cost_paise: int
    profit_paise: int

    @property
    def margin_pct(self) -> float | None:
        if self.revenue_paise == 0:
            return None
        return round(self.profit_paise / self.revenue_paise * 100, 2)


@dataclass(frozen=True, slots=True)
class ReportPaymentRecord:
    """Payment totals grouped by the snapshotted method name."""

    payment_method_name: str
    sales_count: int
    revenue_paise: int


@dataclass(frozen=True, slots=True)
class ReportDeltasRecord:
    """Percentage change against the preceding equal-length range."""

    revenue_pct: float | None
    cogs_pct: float | None
    gross_profit_pct: float | None
    units_sold_pct: float | None
    sales_count_pct: float | None
    previous_gross_margin_pct: float | None


@dataclass(frozen=True, slots=True)
class ReportSummaryData:
    """Everything the Owner summary response serializes."""

    range: DashboardRangeRecord
    current: RangeMetricsRecord
    inventory: InventorySnapshotRecord
    previous: RangeMetricsRecord
    deltas: ReportDeltasRecord


@dataclass(frozen=True, slots=True)
class ReportTimeseriesData:
    """Resolved range, chosen granularity and the zero-filled buckets."""

    from_date: date
    to_date: date
    granularity: ReportGranularity
    buckets: Sequence[ReportTrendBucketRecord]


@dataclass(frozen=True, slots=True)
class ReportProductsData:
    """Product rows plus the range totals used for share percentages."""

    sort: ReportSort
    current: RangeMetricsRecord
    rows: Sequence[ReportProductRecord]


@dataclass(frozen=True, slots=True)
class ReportCategoriesData:
    """Category rows plus the range revenue used for share percentages."""

    current: RangeMetricsRecord
    rows: Sequence[ReportCategoryRecord]


@dataclass(frozen=True, slots=True)
class ReportPaymentsData:
    """Payment rows plus the range revenue used for share percentages."""

    current: RangeMetricsRecord
    rows: Sequence[ReportPaymentRecord]


class ReportsRepository(Protocol):
    """Read-only persistence boundary used by `ReportsService`."""

    async def range_metrics(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> RangeMetricsRecord: ...

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord: ...

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: ReportGranularity,
    ) -> Sequence[ReportTrendBucketRecord]: ...

    async def products(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        sort: ReportSort,
        limit: int,
    ) -> Sequence[ReportProductRecord]: ...

    async def categories(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportCategoryRecord]: ...

    async def payments(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportPaymentRecord]: ...


__all__ = [
    "ReportCategoriesData",
    "ReportCategoryRecord",
    "ReportDeltasRecord",
    "ReportGranularity",
    "ReportPaymentRecord",
    "ReportPaymentsData",
    "ReportProductRecord",
    "ReportProductsData",
    "ReportSort",
    "ReportSummaryData",
    "ReportTimeseriesData",
    "ReportTrendBucketRecord",
    "ReportsRepository",
]
