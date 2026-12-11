"""Domain records and repository interface for sales (05-data-model.md §4.6-4.7).

The repository owns SQL and row mapping; `SalesService` owns validation, row locking,
totals, idempotency and the transaction boundary. Records are immutable snapshots so the
create response can be built without a second identity-map refresh.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

from app.modules.catalog.models import ProductRecord

SaleStatus = Literal["completed", "void"]


@dataclass(frozen=True, slots=True)
class PaymentMethodRecord:
    """The active/inactive payment method a sale can reference."""

    id: UUID
    name: str
    is_active: bool


@dataclass(frozen=True, slots=True)
class SaleItemRecord:
    """One immutable sale line with its product and price snapshots."""

    id: UUID
    sale_id: UUID
    product_id: UUID
    product_name: str
    sku: str
    quantity: int
    unit_price_paise: int
    unit_cost_paise: int
    line_total_paise: int
    line_cost_paise: int
    line_profit_paise: int


@dataclass(frozen=True, slots=True)
class SaleRecord:
    """A sale plus its lines."""

    id: UUID
    sale_code: str
    client_reference: UUID
    sold_at: datetime
    status: SaleStatus
    payment_method_id: UUID
    payment_method_name: str
    customer_name: str | None
    customer_phone: str | None
    note: str | None
    subtotal_paise: int
    total_paise: int
    total_cost_paise: int
    gross_profit_paise: int
    created_by: UUID | None
    created_by_name: str
    created_at: datetime
    voided_at: datetime | None
    voided_by: UUID | None
    voided_by_name: str | None
    void_reason: str | None
    items: tuple[SaleItemRecord, ...]


@dataclass(frozen=True, slots=True)
class SaleInsert:
    """Values for the `sales` row, excluding generated ids and audit timestamps."""

    sale_code: str
    client_reference: UUID
    sold_at: datetime
    payment_method_id: UUID
    payment_method_name: str
    customer_name: str | None
    customer_phone: str | None
    note: str | None
    subtotal_paise: int
    total_paise: int
    total_cost_paise: int
    gross_profit_paise: int
    actor_id: UUID
    actor_name: str


@dataclass(frozen=True, slots=True)
class SaleItemInsert:
    """Values for one `sale_items` row (the sale id is passed separately)."""

    product_id: UUID
    product_name: str
    sku: str
    quantity: int
    unit_price_paise: int
    unit_cost_paise: int
    line_total_paise: int
    line_cost_paise: int
    line_profit_paise: int


class SalesRepository(Protocol):
    """Persistence boundary used by `SalesService`."""

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None: ...

    async def lock_products(self, product_ids: Sequence[UUID]) -> list[ProductRecord]: ...

    async def get_by_client_reference(self, client_reference: UUID) -> SaleRecord | None: ...

    async def next_sale_code(self) -> str: ...

    async def insert_sale(self, values: SaleInsert) -> SaleRecord: ...

    async def insert_items(
        self,
        sale_id: UUID,
        items: Sequence[SaleItemInsert],
    ) -> tuple[SaleItemRecord, ...]: ...
