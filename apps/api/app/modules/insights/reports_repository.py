"""SQLAlchemy read repository for financial reports (05-data-model.md §6).

All financial queries filter `sales.status = 'completed'`, so voided sales never
contribute to revenue, COGS, profit, units, buckets, products, categories or
payments. Summary metrics and current inventory delegate to the dashboard
repository so reports reconcile exactly with the dashboard and sales summary.

Payment totals group by `sales.payment_method_name`, the snapshot taken when the
sale was recorded; renaming or deactivating a method later never rewrites history.
Category attribution joins the current product category, because sale lines do not
snapshot a category.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any, cast

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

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
from app.modules.insights.repository import SqlDashboardRepository

_TREND_UNIT: dict[ReportGranularity, str] = {
    "day": "day",
    "week": "week",
    "month": "month",
}

_PRODUCT_ORDER_BY: dict[ReportSort, str] = {
    "units": "a.units_sold desc, a.revenue_paise desc, lower(l.product_name) asc, a.product_id asc",
    "revenue": (
        "a.revenue_paise desc, a.units_sold desc, lower(l.product_name) asc, a.product_id asc"
    ),
    "profit": (
        "a.profit_paise desc, a.revenue_paise desc, lower(l.product_name) asc, a.product_id asc"
    ),
}

_PRODUCTS_SQL = """
    with line_agg as (
      select
        i.product_id,
        coalesce(sum(i.quantity), 0)::bigint as units_sold,
        coalesce(sum(i.line_total_paise), 0)::bigint as revenue_paise,
        coalesce(sum(i.line_cost_paise), 0)::bigint as cost_paise,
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
      not coalesce(p.is_active, false) as is_archived,
      a.units_sold,
      a.revenue_paise,
      a.cost_paise,
      a.profit_paise
    from line_agg a
    join latest_snapshot l
      on l.product_id = a.product_id and l.rank = 1
    left join public.products p on p.id = a.product_id
    order by {order_by}
    limit :limit
"""


def _trend_unit(granularity: ReportGranularity) -> str:
    return _TREND_UNIT[granularity]


class SqlReportRepository:
    """Read-only financial report queries for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._dashboard = SqlDashboardRepository(session)

    async def range_metrics(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> RangeMetricsRecord:
        """Delegate to the dashboard query so both surfaces reconcile exactly."""
        return await self._dashboard.range_metrics(start_utc=start_utc, end_utc=end_utc)

    async def inventory_snapshot(self, *, low_stock_limit: int) -> InventorySnapshotRecord:
        """Current active-product inventory; never range-filtered."""
        return await self._dashboard.inventory_snapshot(low_stock_limit=low_stock_limit)

    async def trend(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        granularity: ReportGranularity,
    ) -> Sequence[ReportTrendBucketRecord]:
        unit = _trend_unit(granularity)
        result = await self._session.execute(
            text(
                f"""
                select
                  date_trunc(
                    '{unit}',
                    s.sold_at at time zone 'Asia/Kolkata'
                  )::date as bucket,
                  coalesce(sum(s.total_paise), 0)::bigint as revenue_paise,
                  coalesce(sum(s.total_cost_paise), 0)::bigint as cogs_paise,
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
            ReportTrendBucketRecord(
                bucket=cast(Any, row.bucket),
                revenue_paise=int(row.revenue_paise),
                cogs_paise=int(row.cogs_paise),
                profit_paise=int(row.profit_paise),
                sales_count=int(row.sales_count),
                units_sold=int(row.units_sold),
            )
            for row in result.mappings().all()
        ]

    async def products(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
        sort: ReportSort,
        limit: int,
    ) -> Sequence[ReportProductRecord]:
        result = await self._session.execute(
            text(_PRODUCTS_SQL.format(order_by=_PRODUCT_ORDER_BY[sort])),
            {"start_utc": start_utc, "end_utc": end_utc, "limit": limit},
        )
        return [
            ReportProductRecord(
                product_id=row.product_id,
                name=str(row.name),
                sku=str(row.sku),
                image_path=str(row.image_path) if row.image_path is not None else None,
                is_archived=bool(row.is_archived),
                units_sold=int(row.units_sold),
                revenue_paise=int(row.revenue_paise),
                cost_paise=int(row.cost_paise),
                profit_paise=int(row.profit_paise),
            )
            for row in result.mappings().all()
        ]

    async def categories(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportCategoryRecord]:
        result = await self._session.execute(
            text(
                """
                select
                  c.id as category_id,
                  c.name::text as name,
                  c.is_active,
                  coalesce(sum(i.quantity), 0)::bigint as units_sold,
                  coalesce(sum(i.line_total_paise), 0)::bigint as revenue_paise,
                  coalesce(sum(i.line_cost_paise), 0)::bigint as cost_paise,
                  coalesce(sum(i.line_profit_paise), 0)::bigint as profit_paise
                from public.sale_items i
                join public.sales s on s.id = i.sale_id
                join public.products p on p.id = i.product_id
                join public.categories c on c.id = p.category_id
                where s.status = 'completed'
                  and s.sold_at >= :start_utc
                  and s.sold_at < :end_utc
                group by c.id, c.name, c.is_active
                order by
                  coalesce(sum(i.line_total_paise), 0) desc,
                  lower(c.name) asc,
                  c.id asc
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc},
        )
        return [
            ReportCategoryRecord(
                category_id=row.category_id,
                name=str(row.name),
                is_active=bool(row.is_active),
                units_sold=int(row.units_sold),
                revenue_paise=int(row.revenue_paise),
                cost_paise=int(row.cost_paise),
                profit_paise=int(row.profit_paise),
            )
            for row in result.mappings().all()
        ]

    async def payments(
        self,
        *,
        start_utc: datetime,
        end_utc: datetime,
    ) -> Sequence[ReportPaymentRecord]:
        result = await self._session.execute(
            text(
                """
                select
                  s.payment_method_name::text as payment_method_name,
                  count(*)::int as sales_count,
                  coalesce(sum(s.total_paise), 0)::bigint as revenue_paise
                from public.sales s
                where s.status = 'completed'
                  and s.sold_at >= :start_utc
                  and s.sold_at < :end_utc
                group by s.payment_method_name
                order by
                  coalesce(sum(s.total_paise), 0) desc,
                  lower(s.payment_method_name::text) asc
                """
            ),
            {"start_utc": start_utc, "end_utc": end_utc},
        )
        return [
            ReportPaymentRecord(
                payment_method_name=str(row.payment_method_name),
                sales_count=int(row.sales_count),
                revenue_paise=int(row.revenue_paise),
            )
            for row in result.mappings().all()
        ]


__all__ = ["SqlReportRepository"]
