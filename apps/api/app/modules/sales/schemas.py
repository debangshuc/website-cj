"""Request and response schemas for `POST /sales` (06-api-contract.md §10).

Owner and Staff responses are separate models so Staff responses omit `unit_cost_paise`,
`total_cost_paise`, `gross_profit_paise` and every line cost/profit field entirely rather
than sending nulls. Requests reject unknown fields.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.catalog.schemas import MoneyPaise
from app.modules.sales.models import SaleItemRecord, SaleRecord

MAX_SALE_ITEMS = 50
MAX_LINE_QUANTITY = 100_000
MAX_CUSTOMER_NAME_LENGTH = 120
MAX_CUSTOMER_PHONE_LENGTH = 20
MAX_SALE_NOTE_LENGTH = 500


def _optional_text(value: str | None, *, max_length: int, message: str) -> str | None:
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    if len(text) > max_length:
        raise ValueError(message)
    return text


class SaleLineCreate(BaseModel):
    """One cart line. `unit_price_paise` defaults to the product's selling price."""

    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    quantity: Annotated[int, Field(strict=True, ge=1, le=MAX_LINE_QUANTITY)]
    unit_price_paise: MoneyPaise | None = None


class SaleCreate(BaseModel):
    """`POST /sales` payload."""

    model_config = ConfigDict(extra="forbid")

    client_reference: UUID
    sold_at: datetime | None = None
    payment_method_id: UUID
    customer_name: str | None = None
    customer_phone: str | None = None
    note: str | None = None
    items: list[SaleLineCreate] = Field(min_length=1, max_length=MAX_SALE_ITEMS)

    @field_validator("sold_at")
    @classmethod
    def _sold_at_is_aware(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Provide a timezone-aware sale date.")
        return value

    @field_validator("customer_name")
    @classmethod
    def _customer_name(cls, value: str | None) -> str | None:
        return _optional_text(
            value,
            max_length=MAX_CUSTOMER_NAME_LENGTH,
            message="Customer name is too long.",
        )

    @field_validator("customer_phone")
    @classmethod
    def _customer_phone(cls, value: str | None) -> str | None:
        return _optional_text(
            value,
            max_length=MAX_CUSTOMER_PHONE_LENGTH,
            message="Enter a valid phone number.",
        )

    @field_validator("note")
    @classmethod
    def _note(cls, value: str | None) -> str | None:
        return _optional_text(
            value,
            max_length=MAX_SALE_NOTE_LENGTH,
            message="Note is too long.",
        )


class SaleItemBase(BaseModel):
    id: UUID
    product_id: UUID
    product_name: str
    sku: str
    quantity: int
    unit_price_paise: int
    line_total_paise: int


class SaleItem(SaleItemBase):
    """Owner view: includes the snapshotted cost and line profit."""

    unit_cost_paise: int
    line_cost_paise: int
    line_profit_paise: int


class StaffSaleItem(SaleItemBase):
    """Staff view: cost and profit fields are absent from the model entirely."""


class SaleBase(BaseModel):
    id: UUID
    sale_code: str
    client_reference: UUID
    sold_at: datetime
    status: Literal["completed", "void"]
    payment_method_id: UUID
    payment_method_name: str
    customer_name: str | None
    customer_phone: str | None
    note: str | None
    subtotal_paise: int
    total_paise: int
    created_by: UUID | None
    created_by_name: str
    created_at: datetime
    voided_at: datetime | None
    voided_by: UUID | None
    voided_by_name: str | None
    void_reason: str | None


class Sale(SaleBase):
    """Owner view: includes cost and gross profit totals."""

    total_cost_paise: int
    gross_profit_paise: int
    items: list[SaleItem]


class StaffSale(SaleBase):
    """Staff view: totals only, no cost, profit or margin."""

    items: list[StaffSaleItem]


class SaleEnvelope(BaseModel):
    data: Sale


class StaffSaleEnvelope(BaseModel):
    data: StaffSale


def sale_item(record: SaleItemRecord) -> SaleItem:
    return SaleItem(
        id=record.id,
        product_id=record.product_id,
        product_name=record.product_name,
        sku=record.sku,
        quantity=record.quantity,
        unit_price_paise=record.unit_price_paise,
        unit_cost_paise=record.unit_cost_paise,
        line_total_paise=record.line_total_paise,
        line_cost_paise=record.line_cost_paise,
        line_profit_paise=record.line_profit_paise,
    )


def staff_sale_item(record: SaleItemRecord) -> StaffSaleItem:
    return StaffSaleItem(
        id=record.id,
        product_id=record.product_id,
        product_name=record.product_name,
        sku=record.sku,
        quantity=record.quantity,
        unit_price_paise=record.unit_price_paise,
        line_total_paise=record.line_total_paise,
    )


def _sale_base(record: SaleRecord) -> dict[str, object]:
    return {
        "id": record.id,
        "sale_code": record.sale_code,
        "client_reference": record.client_reference,
        "sold_at": record.sold_at,
        "status": record.status,
        "payment_method_id": record.payment_method_id,
        "payment_method_name": record.payment_method_name,
        "customer_name": record.customer_name,
        "customer_phone": record.customer_phone,
        "note": record.note,
        "subtotal_paise": record.subtotal_paise,
        "total_paise": record.total_paise,
        "created_by": record.created_by,
        "created_by_name": record.created_by_name,
        "created_at": record.created_at,
        "voided_at": record.voided_at,
        "voided_by": record.voided_by,
        "voided_by_name": record.voided_by_name,
        "void_reason": record.void_reason,
    }


def sale_out(record: SaleRecord) -> Sale:
    return Sale(
        **_sale_base(record),
        total_cost_paise=record.total_cost_paise,
        gross_profit_paise=record.gross_profit_paise,
        items=[sale_item(item) for item in record.items],
    )


def staff_sale_out(record: SaleRecord) -> StaffSale:
    return StaffSale(
        **_sale_base(record),
        items=[staff_sale_item(item) for item in record.items],
    )


__all__ = [
    "MAX_SALE_ITEMS",
    "Sale",
    "SaleCreate",
    "SaleEnvelope",
    "SaleLineCreate",
    "StaffSale",
    "StaffSaleEnvelope",
    "sale_out",
    "staff_sale_out",
]
