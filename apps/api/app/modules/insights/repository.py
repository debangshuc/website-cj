"""SQLAlchemy read repository for dashboard aggregates (05-data-model.md §6).

Every financial query filters `sales.status = 'completed'`, so voided sales never
contribute to revenue, COGS, profit, units, trend buckets, best sellers or recent
sales. Inventory metrics read the current `products` balances and are deliberately
not date-filtered.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any, cast

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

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

_TREND_UNIT: dict[DashboardGranularity, str] = {
    "day": "day",
    "week": "week",
    "month": "month",
}

_SALE_ITEM_COUNTS = """
    select sale_id, count(*)::int as items_count
    from public.sale_items
    group by sale_id
"""

_SALE_ITEM_UNITS = """
    select sale_id, coalesce(sum(quantity), 0)::int as units_count
    from public.sale_items
    group by sale_id
"""


def _to_range_metrics(row: Any) -> RangeMetricsRecord:
    return RangeMetricsRecord(
        revenue_paise=int(row.revenue_paise),
        cogs_paise=int(row.cogs_paise),
        gross_profit_paise=int(row.gross_profit_paise),
        sales_count=int(row.sales_count),
        units_sold=int(row.units_sold),
    )


class SqlDashboardRepository:
    """Read-only dashboard queries for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord:
        summary_result = await self._session.execute(
            text(
                """
                select
                  count(*) filter (where p.is_active)::int as total_products,
                  coalesce(
                    sum(p.stock_quantity) filter (where p.is_active),
                    0
                  )::bigint as available_stock_units,
                  count(*) filter (
                    where p.is_active
                      and p.stock_quantity > 0
                      and p.stock_quantity <= p.low_stock_threshold
                  )::int as low_stock_count,
                  count(*) filter (
                    where p.is_active and p.stock_quantity = 0
                  )::int as out_of_stock_count,
                  coalesce(
                    sum(p.stock_quantity * p.purchase_price_paise)
                      filter (where p.is_active),
                    0
                  )::bigint as inventory_value_paise
                from public.products p
                """
            )
        )
        summary = summary_result.mappings().one()
        metrics = InventoryMetricsRecord(
            total_products=int(summary.total_products),
            available_stock_units=int(summary.available_stock_units),
            low_stock_count=int(summary.low_stock_count),
            out_of_stock_count=int(summary.out_of_stock_count),
            inventory_value_paise=int(summary.inventory_value_paise),
        )

        items_result = await self._session.execute(
            text(
                """
                select
                  p.id,
                  p.name,
                  p.sku::text as sku,
                  p.image_path,
                  p.stock_quantity,
                  p.low_stock_threshold
                from public.products p
                where p.is_active
                  and p.stock_quantity <= p.low_stock_threshold
                order by
                  case when p.stock_quantity = 0 then 0 else 1 end,
                  (p.stock_quantity::numeric / greatest(p.low_stock_threshold, 1)) asc,
                  lower(p.name) asc,
                  p.id asc
                limit :limit
                """
            ),
            {"limit": low_stock_limit},
        )
        items = [
            LowStockItemRecord(
                id=row.id,
                name=str(row.name),
                sku=str(row.sku),
                image_path=str(row.image_path) if row.image_path is not None else None,
                stock_quantity=int(row.stock_quantity),
                low_stock_threshold=int(row.low_stock_threshold),
            )
            for row in items_result.mappings().all()
        ]
        return InventorySnapshotRecord(metrics=metrics, low_stock_items=items)

    async def range_metrics(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> RangeMetricsRecord:
        result = await self._session.execute(
            text(
                f"""
                select
                  count(*)::int as sales_count,
                  coalesce(sum(s.total_paise), 0)::bigint as revenue_paise,
                  coalesce(sum(s.total_cost_paise), 0)::bigint as cogs_paise,
                  coalesce(sum(s.gross_profit_paise), 0)::bigint as gross_profit_paise,
                  coalesce(sum(i.units_count), 0)::bigint as units_sold
                from public.sales s
                left join ({_SALE_ITEM_UNITS}) i on i.sale_id = s.id
                where s.status = 'completed'
                  and s.sold_at >= :start_utc
                  and s.sold_at < :end_utc
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc},
        )
        return _to_range_metrics(result.mappings().one())

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: DashboardGranularity,
    ) -> Sequence[TrendBucketRecord]:
        unit = _TREND_UNIT[granularity]
        result = await self._session.execute(
            text(
                f"""
                select
                  date_trunc(
                    '{unit}',
                    s.sold_at at time zone 'Asia/Kolkata'
                  )::date as bucket,
                  coalesce(sum(s.total_paise), 0)::bigint as revenue_paise,
                  coalesce(sum(s.gross_profit_paise), 0)::bigint as profit_paise,
                  coalesce(sum(i.units_count), 0)::bigint as units_sold,
                  count(*)::int as sales_count
                from public.sales s
                left join (
                  select sale_id, coalesce(sum(quantity), 0)::int as units_count
                  from public.sale_items
                  group by sale_id
                ) i on i.sale_id = s.id
                where s.status = 'completed'
                  and s.sold_at >= :start_utc
                  and s.sold_at < :end_utc
                group by 1
                order by 1
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc},
        )
        return [
            TrendBucketRecord(
                bucket=cast(Any, row.bucket),
                revenue_paise=int(row.revenue_paise),
                profit_paise=int(row.profit_paise),
                units_sold=int(row.units_sold),
                sales_count=int(row.sales_count),
            )
            for row in result.mappings().all()
        ]

    async def recent_sales(self, *, limit: int) -> Sequence[RecentSaleRecord]:
        result = await self._session.execute(
            text(
                f"""
                select
                  s.id,
                  s.sale_code,
                  s.sold_at,
                  s.customer_name,
                  s.total_paise,
                  s.status,
                  coalesce(i.items_count, 0)::int as items_count
                from public.sales s
                left join ({_SALE_ITEM_COUNTS}) i on i.sale_id = s.id
                where s.status = 'completed'
                order by s.sold_at desc, s.id desc
                limit :limit
                """
            ),
            {"limit": limit},
        )
        return [
            RecentSaleRecord(
                id=row.id,
                sale_code=str(row.sale_code),
                sold_at=row.sold_at,
                customer_name=str(row.customer_name) if row.customer_name is not None else None,
                items_count=int(row.items_count),
                total_paise=int(row.total_paise),
                status=cast(Any, str(row.status)),
            )
            for row in result.mappings().all()
        ]

    async def best_sellers(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        limit: int,
    ) -> Sequence[BestSellerRecord]:
        result = await self._session.execute(
            text(
                """
                with line_agg as (
                  select
                    i.product_id,
                    coalesce(sum(i.quantity), 0)::bigint as units_sold,
                    coalesce(sum(i.line_total_paise), 0)::bigint as revenue_paise,
                    coalesce(sum(i.line_profit_paise), 0)::bigint as profit_paise
                  from public.sale_items i
                  join public.sales s on s.id = i.sale_id
                  where s.status = 'completed'
                    and s.sold_at >= :start_utc
                    and s.sold_at < :end_utc
                  group by i.product_id
                ),
                latest_snapshot as (
                  select
                    i.product_id,
                    i.product_name,
                    i.sku::text as sku,
                    row_number() over (
                      partition by i.product_id
                      order by s.sold_at desc, i.id desc
                    ) as rank
                  from public.sale_items i
                  join public.sales s on s.id = i.sale_id
                  where s.status = 'completed'
                    and s.sold_at >= :start_utc
                    and s.sold_at < :end_utc
                )
                select
                  a.product_id,
                  l.product_name as name,
                  l.sku,
                  p.image_path,
                  a.units_sold,
                  a.revenue_paise,
                  a.profit_paise
                from line_agg a
                join latest_snapshot l
                  on l.product_id = a.product_id and l.rank = 1
                left join public.products p on p.id = a.product_id
                order by
                  a.units_sold desc,
                  a.revenue_paise desc,
                  lower(l.product_name) asc,
                  a.product_id asc
                limit :limit
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc, "limit": limit},
        )
        return [
            BestSellerRecord(
                product_id=row.product_id,
                name=str(row.name),
                sku=str(row.sku),
                image_path=str(row.image_path) if row.image_path is not None else None,
                units_sold=int(row.units_sold),
                revenue_paise=int(row.revenue_paise),
                profit_paise=int(row.profit_paise),
            )
            for row in result.mappings().all()
        ]


__all__ = ["SqlDashboardRepository"]
