"""Role-aware dashboard response models (06-api-contract.md §7).

Owner and Staff responses are separate Pydantic models so Staff money fields are
absent from the schema entirely instead of serialized as null. `from`/`to` keep
their contract names through aliases.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.insights.models import (
    BestSellerRecord,
    DashboardData,
    DashboardDeltasRecord,
    DashboardRangeRecord,
    LowStockItemRecord,
    RecentSaleRecord,
    TrendBucketRecord,
)
from app.modules.insights.service import average_sale_paise, gross_margin_pct

TIMEZONE = "Asia/Kolkata"


class ComparisonRange(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")


class DashboardRange(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")
    timezone: str = TIMEZONE
    comparison: ComparisonRange | None


class OwnerKpis(BaseModel):
    revenue_paise: int
    cogs_paise: int
    gross_profit_paise: int
    gross_margin_pct: float | None
    inventory_value_paise: int
    total_products: int
    available_stock_units: int
    units_sold: int
    sales_count: int
    average_sale_paise: int
    low_stock_count: int
    out_of_stock_count: int


class StaffKpis(BaseModel):
    total_products: int
    available_stock_units: int
    units_sold: int
    sales_count: int
    low_stock_count: int
    out_of_stock_count: int


class DashboardDeltas(BaseModel):
    revenue_pct: float | None
    gross_profit_pct: float | None
    units_sold_pct: float | None
    sales_count_pct: float | None


class OwnerTrendBucket(BaseModel):
    bucket: date
    revenue_paise: int
    profit_paise: int
    units_sold: int
    sales_count: int


class StaffTrendBucket(BaseModel):
    bucket: date
    units_sold: int
    sales_count: int


class LowStockItem(BaseModel):
    id: UUID
    name: str
    sku: str
    image_url: str | None
    stock_quantity: int
    low_stock_threshold: int
    stock_status: Literal["low", "out"]


class LowStockList(BaseModel):
    total: int
    items: list[LowStockItem]


class OwnerRecentSale(BaseModel):
    id: UUID
    sale_code: str
    sold_at: datetime
    customer_name: str | None
    items_count: int
    total_paise: int
    status: Literal["completed", "void"]


class StaffRecentSale(BaseModel):
    id: UUID
    sale_code: str
    sold_at: datetime
    customer_name: str | None
    items_count: int
    status: Literal["completed", "void"]


class OwnerBestSeller(BaseModel):
    product_id: UUID
    name: str
    sku: str
    image_url: str | None
    units_sold: int
    revenue_paise: int
    profit_paise: int


class StaffBestSeller(BaseModel):
    product_id: UUID
    name: str
    sku: str
    image_url: str | None
    units_sold: int


class OwnerDashboard(BaseModel):
    range: DashboardRange
    kpis: OwnerKpis
    deltas: DashboardDeltas | None
    sales_trend: list[OwnerTrendBucket]
    low_stock: LowStockList
    recent_sales: list[OwnerRecentSale]
    best_sellers: list[OwnerBestSeller]


class StaffDashboard(BaseModel):
    range: DashboardRange
    kpis: StaffKpis
    sales_trend: list[StaffTrendBucket]
    low_stock: LowStockList
    recent_sales: list[StaffRecentSale]
    best_sellers: list[StaffBestSeller]


class OwnerDashboardEnvelope(BaseModel):
    data: OwnerDashboard


class StaffDashboardEnvelope(BaseModel):
    data: StaffDashboard


def _image_url(image_path: str | None, image_base_url: str | None) -> str | None:
    if not image_path or not image_base_url:
        return None
    return f"{image_base_url}/{image_path}"


def _range(record: DashboardRangeRecord) -> DashboardRange:
    comparison = (
        ComparisonRange(
            from_date=record.comparison.from_date,
            to_date=record.comparison.to_date,
        )
        if record.comparison is not None
        else None
    )
    return DashboardRange(
        from_date=record.from_date,
        to_date=record.to_date,
        timezone=TIMEZONE,
        comparison=comparison,
    )


def _low_stock(data: DashboardData, image_base_url: str | None) -> LowStockList:
    return LowStockList(
        total=data.inventory.low_stock_total,
        items=[_low_stock_item(item, image_base_url) for item in data.inventory.low_stock_items],
    )


def _low_stock_item(
    record: LowStockItemRecord,
    image_base_url: str | None,
) -> LowStockItem:
    return LowStockItem(
        id=record.id,
        name=record.name,
        sku=record.sku,
        image_url=_image_url(record.image_path, image_base_url),
        stock_quantity=record.stock_quantity,
        low_stock_threshold=record.low_stock_threshold,
        stock_status=record.stock_status,
    )


def _owner_trend(record: TrendBucketRecord) -> OwnerTrendBucket:
    return OwnerTrendBucket(
        bucket=record.bucket,
        revenue_paise=record.revenue_paise,
        profit_paise=record.profit_paise,
        units_sold=record.units_sold,
        sales_count=record.sales_count,
    )


def _staff_trend(record: TrendBucketRecord) -> StaffTrendBucket:
    return StaffTrendBucket(
        bucket=record.bucket,
        units_sold=record.units_sold,
        sales_count=record.sales_count,
    )


def _owner_recent(record: RecentSaleRecord) -> OwnerRecentSale:
    return OwnerRecentSale(
        id=record.id,
        sale_code=record.sale_code,
        sold_at=record.sold_at,
        customer_name=record.customer_name,
        items_count=record.items_count,
        total_paise=record.total_paise,
        status=record.status,
    )


def _staff_recent(record: RecentSaleRecord) -> StaffRecentSale:
    return StaffRecentSale(
        id=record.id,
        sale_code=record.sale_code,
        sold_at=record.sold_at,
        customer_name=record.customer_name,
        items_count=record.items_count,
        status=record.status,
    )


def _owner_best_seller(
    record: BestSellerRecord,
    image_base_url: str | None,
) -> OwnerBestSeller:
    return OwnerBestSeller(
        product_id=record.product_id,
        name=record.name,
        sku=record.sku,
        image_url=_image_url(record.image_path, image_base_url),
        units_sold=record.units_sold,
        revenue_paise=record.revenue_paise,
        profit_paise=record.profit_paise,
    )


def _staff_best_seller(
    record: BestSellerRecord,
    image_base_url: str | None,
) -> StaffBestSeller:
    return StaffBestSeller(
        product_id=record.product_id,
        name=record.name,
        sku=record.sku,
        image_url=_image_url(record.image_path, image_base_url),
        units_sold=record.units_sold,
    )


def _deltas(record: DashboardDeltasRecord) -> DashboardDeltas:
    return DashboardDeltas(
        revenue_pct=record.revenue_pct,
        gross_profit_pct=record.gross_profit_pct,
        units_sold_pct=record.units_sold_pct,
        sales_count_pct=record.sales_count_pct,
    )


def owner_dashboard(data: DashboardData, *, image_base_url: str | None) -> OwnerDashboard:
    metrics = data.current
    inventory = data.inventory.metrics
    return OwnerDashboard(
        range=_range(data.range),
        kpis=OwnerKpis(
            revenue_paise=metrics.revenue_paise,
            cogs_paise=metrics.cogs_paise,
            gross_profit_paise=metrics.gross_profit_paise,
            gross_margin_pct=gross_margin_pct(metrics),
            inventory_value_paise=inventory.inventory_value_paise,
            total_products=inventory.total_products,
            available_stock_units=inventory.available_stock_units,
            units_sold=metrics.units_sold,
            sales_count=metrics.sales_count,
            average_sale_paise=average_sale_paise(metrics),
            low_stock_count=inventory.low_stock_count,
            out_of_stock_count=inventory.out_of_stock_count,
        ),
        deltas=_deltas(data.deltas) if data.deltas is not None else None,
        sales_trend=[_owner_trend(item) for item in data.trend],
        low_stock=_low_stock(data, image_base_url),
        recent_sales=[_owner_recent(item) for item in data.recent_sales],
        best_sellers=[_owner_best_seller(item, image_base_url) for item in data.best_sellers],
    )


def staff_dashboard(data: DashboardData, *, image_base_url: str | None) -> StaffDashboard:
    metrics = data.current
    inventory = data.inventory.metrics
    return StaffDashboard(
        range=_range(data.range),
        kpis=StaffKpis(
            total_products=inventory.total_products,
            available_stock_units=inventory.available_stock_units,
            units_sold=metrics.units_sold,
            sales_count=metrics.sales_count,
            low_stock_count=inventory.low_stock_count,
            out_of_stock_count=inventory.out_of_stock_count,
        ),
        sales_trend=[_staff_trend(item) for item in data.trend],
        low_stock=_low_stock(data, image_base_url),
        recent_sales=[_staff_recent(item) for item in data.recent_sales],
        best_sellers=[_staff_best_seller(item, image_base_url) for item in data.best_sellers],
    )


__all__ = [
    "OwnerDashboard",
    "OwnerDashboardEnvelope",
    "StaffDashboard",
    "StaffDashboardEnvelope",
    "owner_dashboard",
    "staff_dashboard",
]
