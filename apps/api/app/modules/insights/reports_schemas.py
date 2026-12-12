"""Owner-only report response models (06-api-contract.md §11).

Every report is a single `data` envelope. The summary mirrors the dashboard KPI
definitions and adds COGS/previous-margin deltas for the Reports screen; the
timeseries adds the resolved granularity in `meta` so the chart can label buckets.
"""

from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.insights.reports_models import (
    ReportCategoriesData,
    ReportCategoryRecord,
    ReportPaymentsData,
    ReportProductRecord,
    ReportProductsData,
    ReportSummaryData,
    ReportTimeseriesData,
)
from app.modules.insights.service import average_sale_paise, gross_margin_pct

TIMEZONE = "Asia/Kolkata"


class ReportComparisonRange(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")


class ReportRange(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")
    timezone: str = TIMEZONE
    comparison: ReportComparisonRange


class ReportSummaryKpis(BaseModel):
    revenue_paise: int
    cogs_paise: int
    gross_profit_paise: int
    gross_margin_pct: float | None
    sales_count: int
    units_sold: int
    average_sale_paise: int
    inventory_value_paise: int
    total_products: int
    available_stock_units: int
    low_stock_count: int
    out_of_stock_count: int


class ReportSummaryDeltas(BaseModel):
    revenue_pct: float | None
    cogs_pct: float | None
    gross_profit_pct: float | None
    units_sold_pct: float | None
    sales_count_pct: float | None
    previous_gross_margin_pct: float | None


class ReportSummary(BaseModel):
    range: ReportRange
    kpis: ReportSummaryKpis
    deltas: ReportSummaryDeltas


class ReportSummaryEnvelope(BaseModel):
    data: ReportSummary


class ReportTimeseriesBucket(BaseModel):
    bucket: date
    revenue_paise: int
    cogs_paise: int
    profit_paise: int
    sales_count: int
    units_sold: int


class ReportTimeseriesMeta(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")
    timezone: str = TIMEZONE
    granularity: Literal["day", "week", "month"]


class ReportTimeseriesEnvelope(BaseModel):
    data: list[ReportTimeseriesBucket]
    meta: ReportTimeseriesMeta


class ReportProduct(BaseModel):
    product_id: UUID
    name: str
    sku: str
    image_url: str | None
    is_archived: bool
    units_sold: int
    revenue_paise: int
    cost_paise: int
    profit_paise: int
    margin_pct: float | None
    share_pct: float | None


class ReportProductEnvelope(BaseModel):
    data: list[ReportProduct]


class ReportCategory(BaseModel):
    category_id: UUID
    name: str
    is_active: bool
    units_sold: int
    revenue_paise: int
    cost_paise: int
    profit_paise: int
    margin_pct: float | None
    share_pct: float | None


class ReportCategoryEnvelope(BaseModel):
    data: list[ReportCategory]


class ReportPayment(BaseModel):
    payment_method_name: str
    sales_count: int
    revenue_paise: int
    share_pct: float | None


class ReportPaymentEnvelope(BaseModel):
    data: list[ReportPayment]


def _image_url(image_path: str | None, image_base_url: str | None) -> str | None:
    if not image_path or not image_base_url:
        return None
    return f"{image_base_url}/{image_path}"


def _range(data: ReportSummaryData) -> ReportRange:
    comparison = data.range.comparison
    assert comparison is not None
    return ReportRange(
        from_date=data.range.from_date,
        to_date=data.range.to_date,
        timezone=TIMEZONE,
        comparison=ReportComparisonRange(
            from_date=comparison.from_date,
            to_date=comparison.to_date,
        ),
    )


def report_summary(data: ReportSummaryData) -> ReportSummary:
    metrics = data.current
    inventory = data.inventory.metrics
    return ReportSummary(
        range=_range(data),
        kpis=ReportSummaryKpis(
            revenue_paise=metrics.revenue_paise,
            cogs_paise=metrics.cogs_paise,
            gross_profit_paise=metrics.gross_profit_paise,
            gross_margin_pct=gross_margin_pct(metrics),
            sales_count=metrics.sales_count,
            units_sold=metrics.units_sold,
            average_sale_paise=average_sale_paise(metrics),
            inventory_value_paise=inventory.inventory_value_paise,
            total_products=inventory.total_products,
            available_stock_units=inventory.available_stock_units,
            low_stock_count=inventory.low_stock_count,
            out_of_stock_count=inventory.out_of_stock_count,
        ),
        deltas=ReportSummaryDeltas(
            revenue_pct=data.deltas.revenue_pct,
            cogs_pct=data.deltas.cogs_pct,
            gross_profit_pct=data.deltas.gross_profit_pct,
            units_sold_pct=data.deltas.units_sold_pct,
            sales_count_pct=data.deltas.sales_count_pct,
            previous_gross_margin_pct=data.deltas.previous_gross_margin_pct,
        ),
    )


def report_timeseries(data: ReportTimeseriesData) -> ReportTimeseriesEnvelope:
    return ReportTimeseriesEnvelope(
        data=[
            ReportTimeseriesBucket(
                bucket=row.bucket,
                revenue_paise=row.revenue_paise,
                cogs_paise=row.cogs_paise,
                profit_paise=row.profit_paise,
                sales_count=row.sales_count,
                units_sold=row.units_sold,
            )
            for row in data.buckets
        ],
        meta=ReportTimeseriesMeta(
            from_date=data.from_date,
            to_date=data.to_date,
            granularity=data.granularity,
        ),
    )


def _product(
    record: ReportProductRecord,
    *,
    image_url: str | None,
    share: float | None,
) -> ReportProduct:
    return ReportProduct(
        product_id=record.product_id,
        name=record.name,
        sku=record.sku,
        image_url=image_url,
        is_archived=record.is_archived,
        units_sold=record.units_sold,
        revenue_paise=record.revenue_paise,
        cost_paise=record.cost_paise,
        profit_paise=record.profit_paise,
        margin_pct=record.margin_pct,
        share_pct=share,
    )


def _category(record: ReportCategoryRecord, share: float | None) -> ReportCategory:
    return ReportCategory(
        category_id=record.category_id,
        name=record.name,
        is_active=record.is_active,
        units_sold=record.units_sold,
        revenue_paise=record.revenue_paise,
        cost_paise=record.cost_paise,
        profit_paise=record.profit_paise,
        margin_pct=record.margin_pct,
        share_pct=share,
    )


def report_products(
    data: ReportProductsData,
    *,
    image_base_url: str | None,
    shares: list[float | None],
) -> ReportProductEnvelope:
    return ReportProductEnvelope(
        data=[
            _product(
                record,
                image_url=_image_url(record.image_path, image_base_url),
                share=share,
            )
            for record, share in zip(data.rows, shares, strict=True)
        ]
    )


def report_categories(
    data: ReportCategoriesData,
    *,
    shares: list[float | None],
) -> ReportCategoryEnvelope:
    return ReportCategoryEnvelope(
        data=[_category(record, share) for record, share in zip(data.rows, shares, strict=True)]
    )


def report_payments(
    data: ReportPaymentsData,
    *,
    shares: list[float | None],
) -> ReportPaymentEnvelope:
    return ReportPaymentEnvelope(
        data=[
            ReportPayment(
                payment_method_name=record.payment_method_name,
                sales_count=record.sales_count,
                revenue_paise=record.revenue_paise,
                share_pct=share,
            )
            for record, share in zip(data.rows, shares, strict=True)
        ]
    )


__all__ = [
    "ReportCategoryEnvelope",
    "ReportPaymentEnvelope",
    "ReportProductEnvelope",
    "ReportSummaryEnvelope",
    "ReportTimeseriesEnvelope",
    "report_categories",
    "report_payments",
    "report_products",
    "report_summary",
    "report_timeseries",
]
