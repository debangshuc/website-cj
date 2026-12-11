"""CSV cell formatting for the Owner exports (06-api-contract.md §14).

Money leaves the API as decimal rupees, not paise. Text cells that a spreadsheet could
interpret as a formula are prefixed with a single quote (AC-48). Numeric cells are never
escaped, so negative profit stays a number.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal

from app.core.dates import IST
from app.modules.catalog.models import ProductRecord
from app.modules.sales.models import SaleExportLineRecord

BOM = "\ufeff"
LINETERMINATOR = "\r\n"

PRODUCT_HEADERS: tuple[str, ...] = (
    "name",
    "sku",
    "category",
    "description",
    "purchase_price_inr",
    "selling_price_inr",
    "stock_quantity",
    "low_stock_threshold",
    "stock_status",
    "inventory_value_inr",
    "is_active",
    "updated_at",
)

SALES_HEADERS: tuple[str, ...] = (
    "sale_code",
    "sold_at_ist",
    "status",
    "payment_method",
    "customer_name",
    "customer_phone",
    "product_name",
    "sku",
    "quantity",
    "unit_price_inr",
    "line_total_inr",
    "unit_cost_inr",
    "line_cost_inr",
    "line_profit_inr",
    "sale_total_inr",
    "sale_cost_inr",
    "sale_profit_inr",
    "created_by_name",
    "note",
)

# `=` and `@` start formulas; `+`/`-` start numeric-looking formulas; tab and CR can
# hide a formula at the start of a cell.
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def rupee_cell(paise: int) -> str:
    """Format integer paise as decimal rupees with exactly two decimals."""
    return f"{Decimal(paise) / Decimal(100):.2f}"


def text_cell(value: str | None) -> str:
    """Return text safe for a spreadsheet cell, escaping formula prefixes."""
    if value is None:
        return ""
    if value.startswith(_FORMULA_PREFIXES):
        return f"'{value}"
    return value


def ist_timestamp(value: datetime) -> str:
    """Render a timestamp as an IST wall-clock value for spreadsheet-friendly CSVs."""
    return value.astimezone(IST).strftime("%Y-%m-%d %H:%M:%S")


def utc_timestamp(value: datetime) -> str:
    """Render an audit timestamp as ISO 8601 UTC."""
    return value.astimezone(UTC).isoformat(timespec="seconds")


def product_row(record: ProductRecord) -> tuple[object, ...]:
    return (
        text_cell(record.name),
        text_cell(record.sku),
        text_cell(record.category_name),
        text_cell(record.description),
        rupee_cell(record.purchase_price_paise),
        rupee_cell(record.selling_price_paise),
        record.stock_quantity,
        record.low_stock_threshold,
        record.stock_status,
        rupee_cell(record.inventory_value_paise),
        "true" if record.is_active else "false",
        utc_timestamp(record.updated_at),
    )


def sale_line_row(record: SaleExportLineRecord) -> tuple[object, ...]:
    return (
        text_cell(record.sale_code),
        ist_timestamp(record.sold_at),
        record.status,
        text_cell(record.payment_method_name),
        text_cell(record.customer_name),
        text_cell(record.customer_phone),
        text_cell(record.product_name),
        text_cell(record.sku),
        record.quantity,
        rupee_cell(record.unit_price_paise),
        rupee_cell(record.line_total_paise),
        rupee_cell(record.unit_cost_paise),
        rupee_cell(record.line_cost_paise),
        rupee_cell(record.line_profit_paise),
        rupee_cell(record.sale_total_paise),
        rupee_cell(record.sale_cost_paise),
        rupee_cell(record.sale_profit_paise),
        text_cell(record.created_by_name),
        text_cell(record.note),
    )


def product_filename(today: date) -> str:
    return f"retro-chibi-products_{today.isoformat()}.csv"


def sales_filename(start: date, end: date) -> str:
    return f"retro-chibi-sales_{start.isoformat()}_{end.isoformat()}.csv"
