"""Domain records and repository interface for dashboard aggregates.

`insights` owns no tables; it only reads the catalogue and sales ledgers. The
repository owns SQL and row mapping, while `DashboardService` owns date-range
resolution, comparison deltas and zero-filled trend buckets.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal, Protocol
from uuid import UUID

DashboardGranularity = Literal["day", "week", "month"]


@dataclass(frozen=True, slots=True)
class ComparisonRangeRecord:
    """The immediately preceding equal-length range (05-data-model.md §6.1)."""

    from_date: date
    to_date: date


@dataclass(frozen=True, slots=True)
class DashboardRangeRecord:
    """Resolved inclusive IST range plus the optional comparison range."""

    from_date: date
    to_date: date
    comparison: ComparisonRangeRecord | None


@dataclass(frozen=True, slots=True)
class RangeMetricsRecord:
    """Sales metrics for one completed-sales range; voided sales never contribute."""

    revenue_paise: int
    cogs_paise: int
    gross_profit_paise: int
    sales_count: int
    units_sold: int


@dataclass(frozen=True, slots=True)
class InventoryMetricsRecord:
    """Current active-product totals; these are never date-filtered."""

    total_products: int
    available_stock_units: int
    low_stock_count: int
    out_of_stock_count: int
    inventory_value_paise: int


@dataclass(frozen=True, slots=True)
class LowStockItemRecord:
    """One active product at or below its low-stock threshold."""

    id: UUID
    name: str
    sku: str
    image_path: str | None
    stock_quantity: int
    low_stock_threshold: int

    @property
    def stock_status(self) -> Literal["low", "out"]:
        return "out" if self.stock_quantity == 0 else "low"


@dataclass(frozen=True, slots=True)
class InventorySnapshotRecord:
    """Current inventory metrics plus the alert list and its total."""

    metrics: InventoryMetricsRecord
    low_stock_items: Sequence[LowStockItemRecord]

    @property
    def low_stock_total(self) -> int:
        return self.metrics.low_stock_count + self.metrics.out_of_stock_count


@dataclass(frozen=True, slots=True)
class TrendBucketRecord:
    """One non-empty trend bucket; the service zero-fills the gaps."""

    bucket: date
    revenue_paise: int
    profit_paise: int
    units_sold: int
    sales_count: int


@dataclass(frozen=True, slots=True)
class RecentSaleRecord:
    """A latest completed sale shown in the recent-sales card."""

    id: UUID
    sale_code: str
    sold_at: datetime
    customer_name: str | None
    items_count: int
    total_paise: int
    status: Literal["completed", "void"]


@dataclass(frozen=True, slots=True)
class BestSellerRecord:
    """A product grouped from range-filtered sale-line snapshots."""

    product_id: UUID
    name: str
    sku: str
    image_path: str | None
    units_sold: int
    revenue_paise: int
    profit_paise: int


@dataclass(frozen=True, slots=True)
class DashboardDeltasRecord:
    """Percentage change against the comparison range; each is null when prior = 0."""

    revenue_pct: float | None
    gross_profit_pct: float | None
    units_sold_pct: float | None
    sales_count_pct: float | None


@dataclass(frozen=True, slots=True)
class DashboardData:
    """Everything the role-aware dashboard serializes."""

    range: DashboardRangeRecord
    current: RangeMetricsRecord
    inventory: InventorySnapshotRecord
    trend: Sequence[TrendBucketRecord]
    recent_sales: Sequence[RecentSaleRecord]
    best_sellers: Sequence[BestSellerRecord]
    previous: RangeMetricsRecord | None
    deltas: DashboardDeltasRecord | None


class DashboardRepository(Protocol):
    """Read-only persistence boundary used by `DashboardService`."""

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord: ...

    async def range_metrics(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> RangeMetricsRecord: ...

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: DashboardGranularity,
    ) -> Sequence[TrendBucketRecord]: ...

    async def recent_sales(self, *, limit: int) -> Sequence[RecentSaleRecord]: ...

    async def best_sellers(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        limit: int,
    ) -> Sequence[BestSellerRecord]: ...


__all__ = [
    "BestSellerRecord",
    "ComparisonRangeRecord",
    "DashboardData",
    "DashboardDeltasRecord",
    "DashboardGranularity",
    "DashboardRangeRecord",
    "DashboardRepository",
    "InventoryMetricsRecord",
    "InventorySnapshotRecord",
    "LowStockItemRecord",
    "RangeMetricsRecord",
    "RecentSaleRecord",
    "TrendBucketRecord",
]
