"""Inventory movement records and the repository interface.

The ledger is append-only (05-data-model.md §4.8). The repository owns SQL and row
mapping; the service owns validation, row locking, transactions and activity. Product
records come from the catalogue module so stock mutations always return the same shape
as the product endpoints.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

from app.modules.catalog.models import ProductRecord

MovementType = Literal["stock_in", "sale", "void", "adjustment"]
AdjustmentReason = Literal["damage", "count_correction", "customer_return", "sample", "other"]


@dataclass(frozen=True, slots=True)
class MovementRecord:
    """One immutable inventory movement."""

    id: UUID
    product_id: UUID
    movement_type: MovementType
    quantity_delta: int
    balance_after: int
    unit_cost_paise: int | None
    reason: AdjustmentReason | None
    note: str | None
    sale_id: UUID | None
    sale_code: str | None
    created_by_name: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class MovementListResult:
    items: list[MovementRecord]
    total: int


@dataclass(frozen=True, slots=True)
class MovementInsert:
    """Values for one append-only movement row."""

    product_id: UUID
    movement_type: MovementType
    quantity_delta: int
    balance_after: int
    unit_cost_paise: int | None
    reason: AdjustmentReason | None
    note: str | None
    sale_id: UUID | None
    actor_id: UUID
    actor_name: str


@dataclass(frozen=True, slots=True)
class SaleMovementLine:
    """A sale/void movement line; the sales service computes `balance_after`."""

    product_id: UUID
    quantity: int
    balance_after: int


class InventoryRepository(Protocol):
    """Persistence boundary used by `InventoryService`."""

    async def lock_product(self, product_id: UUID) -> ProductRecord | None: ...

    async def get_product(self, product_id: UUID) -> ProductRecord | None: ...

    async def apply_stock_change(
        self,
        product_id: UUID,
        *,
        stock_quantity: int,
        purchase_price_paise: int | None,
        actor_id: UUID,
    ) -> ProductRecord | None: ...

    async def insert_movement(self, values: MovementInsert) -> MovementRecord: ...

    async def list_movements(
        self,
        product_id: UUID,
        *,
        page: int,
        page_size: int,
    ) -> MovementListResult: ...
