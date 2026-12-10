"""Request and response schemas for the stock endpoints (06-api-contract.md §8).

Owner and Staff responses are separate models so Staff never receives `unit_cost_paise`
in product or movement payloads. Requests reject unknown fields: the ledger is
append-only and product/stock changes are only made through these operations.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.catalog.schemas import (
    MAX_NOTE_LENGTH,
    ListMeta,
    MoneyPaise,
    ProductItem,
    StaffProductItem,
)
from app.modules.inventory.models import AdjustmentReason, MovementRecord, MovementType

MAX_STOCK_QUANTITY = 100_000


def _validate_note(value: str | None) -> str | None:
    if value is None:
        return None
    note = value.strip()
    if not note:
        return None
    if len(note) > MAX_NOTE_LENGTH:
        raise ValueError("Keep the note to 300 characters or fewer.")
    return note


class StockInRequest(BaseModel):
    """`POST /products/{id}/stock-in` payload (Owner only)."""

    model_config = ConfigDict(extra="forbid")

    quantity: Annotated[int, Field(strict=True)]
    unit_cost_paise: MoneyPaise
    note: str | None = None

    _note = field_validator("note")(_validate_note)

    @field_validator("quantity")
    @classmethod
    def _quantity_in_range(cls, value: int) -> int:
        if not 1 <= value <= MAX_STOCK_QUANTITY:
            raise ValueError("Enter at least 1 unit.")
        return value


class AdjustmentRequest(BaseModel):
    """`POST /products/{id}/adjustments` payload (Owner + Staff)."""

    model_config = ConfigDict(extra="forbid")

    quantity_delta: Annotated[int, Field(strict=True)]
    reason: AdjustmentReason
    note: str | None = None

    _note = field_validator("note")(_validate_note)

    @field_validator("quantity_delta")
    @classmethod
    def _delta_in_range(cls, value: int) -> int:
        if value == 0:
            raise ValueError("Enter a non-zero adjustment.")
        if abs(value) > MAX_STOCK_QUANTITY:
            raise ValueError("Enter a whole number of units.")
        return value

    @model_validator(mode="after")
    def _other_requires_note(self) -> AdjustmentRequest:
        if self.reason == "other" and not self.note:
            raise ValueError("Add a note for this adjustment.")
        return self


class MovementItemBase(BaseModel):
    id: UUID
    movement_type: MovementType
    quantity_delta: int
    balance_after: int
    reason: AdjustmentReason | None
    note: str | None
    sale_id: UUID | None
    sale_code: str | None
    created_by_name: str
    created_at: datetime


class MovementItem(MovementItemBase):
    """Owner view: includes the unit cost captured by a stock-in."""

    unit_cost_paise: int | None


class StaffMovementItem(MovementItemBase):
    """Staff view: the cost field is absent from the model entirely."""


class MovementListEnvelope(BaseModel):
    data: list[MovementItem]
    meta: ListMeta


class StaffMovementListEnvelope(BaseModel):
    data: list[StaffMovementItem]
    meta: ListMeta


class StockInResponse(BaseModel):
    product: ProductItem
    movement: MovementItem


class AdjustmentResponse(BaseModel):
    product: ProductItem
    movement: MovementItem


class StaffAdjustmentResponse(BaseModel):
    product: StaffProductItem
    movement: StaffMovementItem


def movement_item(record: MovementRecord) -> MovementItem:
    return MovementItem(
        id=record.id,
        movement_type=record.movement_type,
        quantity_delta=record.quantity_delta,
        balance_after=record.balance_after,
        unit_cost_paise=record.unit_cost_paise,
        reason=record.reason,
        note=record.note,
        sale_id=record.sale_id,
        sale_code=record.sale_code,
        created_by_name=record.created_by_name,
        created_at=record.created_at,
    )


def staff_movement_item(record: MovementRecord) -> StaffMovementItem:
    return StaffMovementItem(
        id=record.id,
        movement_type=record.movement_type,
        quantity_delta=record.quantity_delta,
        balance_after=record.balance_after,
        reason=record.reason,
        note=record.note,
        sale_id=record.sale_id,
        sale_code=record.sale_code,
        created_by_name=record.created_by_name,
        created_at=record.created_at,
    )


__all__ = [
    "MAX_STOCK_QUANTITY",
    "AdjustmentRequest",
    "AdjustmentResponse",
    "MovementItem",
    "MovementListEnvelope",
    "StaffAdjustmentResponse",
    "StaffMovementItem",
    "StaffMovementListEnvelope",
    "StockInRequest",
    "StockInResponse",
    "movement_item",
    "staff_movement_item",
]
