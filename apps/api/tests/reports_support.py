"""In-memory report repository for API tests.

The fake mirrors the repository contract instead of SQL text. Real IST boundaries,
void exclusion, snapshot grouping, category joins and reconciliation with the
sales summary are covered by `test_reports_db.py` against the disposable local
PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from uuid import UUID, uuid4

from tests.dashboard_support import make_inventory_snapshot

from app.core.dates import IST
from app.modules.insights.models import (
    InventorySnapshotRecord,
    RangeMetricsRecord,
)
from app.modules.insights.reports_models import (
    ReportCategoryRecord,
    ReportGranularity,
    ReportPaymentRecord,
    ReportProductRecord,
    ReportSort,
    ReportTrendBucketRecord,
)


@dataclass(frozen=True, slots=True)
class ReportLineFact:
    """One sale line with the product/category facts a report needs."""

    product_id: UUID
    product_name: str
    sku: str
    category_id: UUID
    category_name: str
    quantity: int
    unit_price_paise: int
    unit_cost_paise: int
    category_active: bool = True

    @property
    def line_total_paise(self) -> int:
        return self.unit_price_paise * self.quantity

    @property
    def line_cost_paise(self) -> int:
        return self.unit_cost_paise * self.quantity

    @property
    def line_profit_paise(self) -> int:
        return self.line_total_paise - self.line_cost_paise


@dataclass(frozen=True, slots=True)
class ReportSaleFact:
    """One stored sale reduced to the fields reports aggregate."""

    sold_at: datetime
    payment_method_name: str
    lines: tuple[ReportLineFact, ...]
    status: str = "completed"
    id: UUID = field(default_factory=uuid4)

    @property
    def total_paise(self) -> int:
        return sum(line.line_total_paise for line in self.lines)

    @property
    def total_cost_paise(self) -> int:
        return sum(line.line_cost_paise for line in self.lines)

    @property
    def gross_profit_paise(self) -> int:
        return self.total_paise - self.total_cost_paise

    @property
    def units_sold(self) -> int:
        return sum(line.quantity for line in self.lines)


class FakeReportRepository:
    """Serve report aggregates from in-memory sale facts."""

    def __init__(
        self,
        *sales: ReportSaleFact,
        inventory: InventorySnapshotRecord | None = None,
        image_paths: dict[UUID, str | None] | None = None,
        archived_product_ids: set[UUID] | None = None,
    ) -> None:
        self.sales = list(sales)
        self.inventory = inventory or make_inventory_snapshot()
        self.image_paths = image_paths or {}
        self.archived_product_ids = archived_product_ids or set()
        self.calls: list[str] = []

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

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord:
        self.calls.append("inventory_snapshot")
        items = tuple(self.inventory.low_stock_items)[:low_stock_limit]
        return InventorySnapshotRecord(metrics=self.inventory.metrics, low_stock_items=items)

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: ReportGranularity,
    ) -> Sequence[ReportTrendBucketRecord]:
        self.calls.append("trend")
        grouped: dict[date, list[ReportSaleFact]] = {}
        for row in self._completed(start_utc, end_utc):
            grouped.setdefault(_bucket(row.sold_at, granularity), []).append(row)
        return [
            ReportTrendBucketRecord(
                bucket=bucket,
                revenue_paise=sum(row.total_paise for row in rows),
                cogs_paise=sum(row.total_cost_paise for row in rows),
                profit_paise=sum(row.gross_profit_paise for row in rows),
                sales_count=len(rows),
                units_sold=sum(row.units_sold for row in rows),
            )
            for bucket, rows in sorted(grouped.items())
        ]

    async def products(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        sort: ReportSort,
        limit: int,
    ) -> Sequence[ReportProductRecord]:
        self.calls.append("products")
        grouped = self._product_totals(start_utc, end_utc)
        ordered = sorted(grouped.values(), key=lambda row: _product_sort_key(row, sort))
        return ordered[:limit]

    async def categories(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportCategoryRecord]:
        self.calls.append("categories")
        grouped: dict[UUID, ReportCategoryRecord] = {}
        for sale in self._completed(start_utc, end_utc):
            for line in sale.lines:
                existing = grouped.get(line.category_id)
                grouped[line.category_id] = ReportCategoryRecord(
                    category_id=line.category_id,
                    name=line.category_name,
                    is_active=line.category_active,
                    units_sold=(existing.units_sold if existing else 0) + line.quantity,
                    revenue_paise=(existing.revenue_paise if existing else 0)
                    + line.line_total_paise,
                    cost_paise=(existing.cost_paise if existing else 0) + line.line_cost_paise,
                    profit_paise=(existing.profit_paise if existing else 0)
                    + line.line_profit_paise,
                )
        return sorted(
            grouped.values(),
            key=lambda row: (-row.revenue_paise, row.name.lower(), str(row.category_id)),
        )

    async def payments(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportPaymentRecord]:
        self.calls.append("payments")
        grouped: dict[str, ReportPaymentRecord] = {}
        for sale in self._completed(start_utc, end_utc):
            existing = grouped.get(sale.payment_method_name)
            grouped[sale.payment_method_name] = ReportPaymentRecord(
                payment_method_name=sale.payment_method_name,
                sales_count=(existing.sales_count if existing else 0) + 1,
                revenue_paise=(existing.revenue_paise if existing else 0) + sale.total_paise,
            )
        return sorted(
            grouped.values(),
            key=lambda row: (-row.revenue_paise, row.payment_method_name.lower()),
        )

    def _completed(self, start_utc: datetime, end_utc: datetime) -> list[ReportSaleFact]:
        return [
            sale
            for sale in self.sales
            if sale.status == "completed" and start_utc <= sale.sold_at < end_utc
        ]

    def _product_totals(
        self,
        start_utc: datetime,
        end_utc: datetime,
    ) -> dict[UUID, ReportProductRecord]:
        grouped: dict[UUID, ReportProductRecord] = {}
        latest: dict[UUID, tuple[datetime, ReportLineFact]] = {}
        for sale in self._completed(start_utc, end_utc):
            for line in sale.lines:
                existing = grouped.get(line.product_id)
                grouped[line.product_id] = ReportProductRecord(
                    product_id=line.product_id,
                    name=line.product_name,
                    sku=line.sku,
                    image_path=self.image_paths.get(line.product_id),
                    is_archived=line.product_id in self.archived_product_ids,
                    units_sold=(existing.units_sold if existing else 0) + line.quantity,
                    revenue_paise=(existing.revenue_paise if existing else 0)
                    + line.line_total_paise,
                    cost_paise=(existing.cost_paise if existing else 0) + line.line_cost_paise,
                    profit_paise=(existing.profit_paise if existing else 0)
                    + line.line_profit_paise,
                )
                previous = latest.get(line.product_id)
                if previous is None or sale.sold_at >= previous[0]:
                    latest[line.product_id] = (sale.sold_at, line)

        # The latest snapshotted name/SKU wins, while the image and archive state
        # come from the current product row.
        rows: list[ReportProductRecord] = []
        for product_id, aggregate in grouped.items():
            _, line = latest[product_id]
            rows.append(
                ReportProductRecord(
                    product_id=product_id,
                    name=line.product_name,
                    sku=line.sku,
                    image_path=aggregate.image_path,
                    is_archived=aggregate.is_archived,
                    units_sold=aggregate.units_sold,
                    revenue_paise=aggregate.revenue_paise,
                    cost_paise=aggregate.cost_paise,
                    profit_paise=aggregate.profit_paise,
                )
            )
        return {row.product_id: row for row in rows}


def _product_sort_key(
    row: ReportProductRecord,
    sort: ReportSort,
) -> tuple[int, int, str, str]:
    if sort == "units":
        return (-row.units_sold, -row.revenue_paise, row.name.lower(), str(row.product_id))
    if sort == "revenue":
        return (-row.revenue_paise, -row.units_sold, row.name.lower(), str(row.product_id))
    return (-row.profit_paise, -row.revenue_paise, row.name.lower(), str(row.product_id))


def _bucket(sold_at: datetime, granularity: ReportGranularity) -> date:
    local = sold_at.astimezone(IST).date()
    if granularity == "day":
        return local
    if granularity == "week":
        return local - timedelta(days=local.weekday())
    return local.replace(day=1)


__all__ = [
    "FakeReportRepository",
    "ReportLineFact",
    "ReportSaleFact",
]
