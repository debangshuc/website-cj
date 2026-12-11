"""Domain records and repository interface for sales (05-data-model.md §4.6-4.7).

The repository owns SQL and row mapping; `SalesService` owns validation, row locking,
totals, idempotency, voiding and the transaction boundary. Records are immutable
snapshots so responses can be built without a second identity-map refresh.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

from app.modules.catalog.models import ProductRecord

SaleStatus = Literal["completed", "void"]
SaleSort = Literal["sold_at_desc", "sold_at_asc", "total_desc", "profit_desc"]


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
class SaleListItemRecord:
    """One row of `GET /sales` plus its line/unit counts (06-api-contract.md §10)."""

    id: UUID
    sale_code: str
    sold_at: datetime
    customer_name: str | None
    customer_phone: str | None
    items_count: int
    units_count: int
    payment_method_name: str
    total_paise: int
    gross_profit_paise: int
    status: SaleStatus
    created_by_name: str


@dataclass(frozen=True, slots=True)
class SaleSummaryRecord:
    """Summary over the filtered range; voided sales never contribute."""

    sales_count: int
    units_count: int
    revenue_paise: int
    gross_profit_paise: int


@dataclass(frozen=True, slots=True)
class SaleFilters:
    """Normalised `GET /sales` query; the service validates and maps query params."""

    search: str | None
    start_utc: datetime
    end_utc: datetime
    payment_method_id: UUID | None
    status: SaleStatus | None
    product_id: UUID | None
    sort: SaleSort
    page: int
    page_size: int


@dataclass(frozen=True, slots=True)
class SaleListResult:
    """One page of sales plus the total and the range summary."""

    items: Sequence[SaleListItemRecord]
    total: int
    summary: SaleSummaryRecord


@dataclass(frozen=True, slots=True)
class SaleExportLineRecord:
    """One sale line with its sale-level fields for the Owner CSV export (§14)."""

    sale_code: str
    sold_at: datetime
    status: SaleStatus
    payment_method_name: str
    customer_name: str | None
    customer_phone: str | None
    product_name: str
    sku: str
    quantity: int
    unit_price_paise: int
    line_total_paise: int
    unit_cost_paise: int
    line_cost_paise: int
    line_profit_paise: int
    sale_total_paise: int
    sale_cost_paise: int
    sale_profit_paise: int
    created_by_name: str
    note: str | None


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


@dataclass(frozen=True, slots=True)
class SaleVoidUpdate:
    """Void metadata written once to a completed sale (05-data-model.md §7.2)."""

    reason: str
    voided_at: datetime
    actor_id: UUID
    actor_name: str


class SalesRepository(Protocol):
    """Persistence boundary used by `SalesService`."""

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None: ...

    async def get_by_id(self, sale_id: UUID) -> SaleRecord | None: ...

    async def lock_sale(self, sale_id: UUID) -> SaleRecord | None: ...

    async def void_sale(self, sale_id: UUID, values: SaleVoidUpdate) -> SaleRecord | None: ...

    async def list_sales(self, filters: SaleFilters) -> SaleListResult: ...

    def iter_lines_for_export(
        self,
        filters: SaleFilters,
    ) -> AsyncIterator[SaleExportLineRecord]: ...

    async def lock_products(self, product_ids: Sequence[UUID]) -> list[ProductRecord]: ...

    async def get_by_client_reference(self, client_reference: UUID) -> SaleRecord | None: ...

    async def next_sale_code(self) -> str: ...

    async def insert_sale(self, values: SaleInsert) -> SaleRecord: ...

    async def insert_items(
        self,
        sale_id: UUID,
        items: Sequence[SaleItemInsert],
    ) -> tuple[SaleItemRecord, ...]: ...
