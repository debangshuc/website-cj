"""In-memory dashboard repository for insights API tests.

The fake mirrors the repository contract instead of SQL text. Real IST boundaries,
void exclusion, grouping and snapshots are covered by `test_dashboard_db.py`
against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4

from app.core.dates import IST
from app.modules.insights.models import (
    BestSellerRecord,
    DashboardGranularity,
    InventoryMetricsRecord,
    InventorySnapshotRecord,
    LowStockItemRecord,
    RangeMetricsRecord,
    RecentSaleRecord,
    TrendBucketRecord,
)


@dataclass(frozen=True, slots=True)
class SaleFact:
    """One stored sale reduced to the fields dashboard aggregates need."""

    sold_at: datetime
    total_paise: int
    total_cost_paise: int
    units_sold: int
    status: Literal["completed", "void"] = "completed"
    items_count: int = 1
    customer_name: str | None = None
    sale_code: str = "RC-000001"

    @property
    def gross_profit_paise(self) -> int:
        return self.total_paise - self.total_cost_paise


def make_low_stock_item(
    *,
    name: str,
    sku: str,
    stock_quantity: int,
    low_stock_threshold: int = 5,
    image_path: str | None = None,
) -> LowStockItemRecord:
    return LowStockItemRecord(
        id=uuid4(),
        name=name,
        sku=sku,
        image_path=image_path,
        stock_quantity=stock_quantity,
        low_stock_threshold=low_stock_threshold,
    )


def make_inventory_snapshot(
    *,
    total_products: int = 3,
    available_stock_units: int = 17,
    low_stock_count: int = 1,
    out_of_stock_count: int = 1,
    inventory_value_paise: int = 250_000,
    low_stock_items: Sequence[LowStockItemRecord] = (),
) -> InventorySnapshotRecord:
    return InventorySnapshotRecord(
        metrics=InventoryMetricsRecord(
            total_products=total_products,
            available_stock_units=available_stock_units,
            low_stock_count=low_stock_count,
            out_of_stock_count=out_of_stock_count,
            inventory_value_paise=inventory_value_paise,
        ),
        low_stock_items=tuple(low_stock_items),
    )


def make_best_seller(
    *,
    name: str,
    sku: str,
    units_sold: int,
    revenue_paise: int,
    profit_paise: int,
    image_path: str | None = None,
    product_id: UUID | None = None,
) -> BestSellerRecord:
    return BestSellerRecord(
        product_id=product_id or uuid4(),
        name=name,
        sku=sku,
        image_path=image_path,
        units_sold=units_sold,
        revenue_paise=revenue_paise,
        profit_paise=profit_paise,
    )


class FakeDashboardRepository:
    """Serve sales facts, current inventory and fixed best sellers from memory."""

    def __init__(
        self,
        *sales: SaleFact,
        inventory: InventorySnapshotRecord | None = None,
        best_sellers: Sequence[BestSellerRecord] = (),
    ) -> None:
        self.sales = list(sales)
        self.inventory = inventory or make_inventory_snapshot()
        self.best_sellers_rows = list(best_sellers)
        self.calls: list[str] = []

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord:
        self.calls.append("inventory_snapshot")
        items = tuple(self.inventory.low_stock_items)[:low_stock_limit]
        return InventorySnapshotRecord(metrics=self.inventory.metrics, low_stock_items=items)

    async def range_metrics(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> RangeMetricsRecord:
        self.calls.append("range_metrics")
        rows = self._completed(start_utc, end_utc)
        return RangeMetricsRecord(
            revenue_paise=sum(row.total_paise for row in rows),
            cogs_paise=sum(row.total_cost_paise for row in rows),
            gross_profit_paise=sum(row.gross_profit_paise for row in rows),
            sales_count=len(rows),
            units_sold=sum(row.units_sold for row in rows),
        )

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: DashboardGranularity,
    ) -> Sequence[TrendBucketRecord]:
        self.calls.append("trend")
        grouped: dict[date, list[SaleFact]] = {}
        for row in self._completed(start_utc, end_utc):
            grouped.setdefault(_bucket(row.sold_at, granularity), []).append(row)
        return [
            TrendBucketRecord(
                bucket=bucket,
                revenue_paise=sum(row.total_paise for row in rows),
                profit_paise=sum(row.gross_profit_paise for row in rows),
                units_sold=sum(row.units_sold for row in rows),
                sales_count=len(rows),
            )
            for bucket, rows in sorted(grouped.items())
        ]

    async def recent_sales(self, *, limit: int) -> Sequence[RecentSaleRecord]:
        self.calls.append("recent_sales")
        rows = sorted(
            (row for row in self.sales if row.status == "completed"),
            key=lambda row: row.sold_at,
            reverse=True,
        )[:limit]
        return [
            RecentSaleRecord(
                id=uuid4(),
                sale_code=row.sale_code,
                sold_at=row.sold_at,
                customer_name=row.customer_name,
                items_count=row.items_count,
                total_paise=row.total_paise,
                status=row.status,
            )
            for row in rows
        ]

    async def best_sellers(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        limit: int,
    ) -> Sequence[BestSellerRecord]:
        self.calls.append("best_sellers")
        if not self._completed(start_utc, end_utc):
            return []
        return self.best_sellers_rows[:limit]

    def _completed(self, start_utc: datetime, end_utc: datetime) -> list[SaleFact]:
        return [
            row
            for row in self.sales
            if row.status == "completed" and start_utc <= row.sold_at < end_utc
        ]


def _bucket(sold_at: datetime, granularity: DashboardGranularity) -> date:
    local = sold_at.astimezone(IST).date()
    if granularity == "day":
        return local
    if granularity == "week":
        return local - timedelta(days=local.weekday())
    return local.replace(day=1)


__all__ = [
    "FakeDashboardRepository",
    "SaleFact",
    "make_best_seller",
    "make_inventory_snapshot",
    "make_low_stock_item",
]
