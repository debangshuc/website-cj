"""Domain records and repository interfaces for the product catalogue.

The repository owns SQL and row mapping; the service owns validation, transactions and
activity. Records are immutable snapshots so a response can be built after the write
without a second identity-map refresh.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

StockStatus = Literal["in", "low", "out", "archived"]
StockFilter = Literal["in", "low", "out", "archived"]
ProductSort = Literal[
    "name_asc",
    "name_desc",
    "stock_asc",
    "stock_desc",
    "price_asc",
    "price_desc",
    "updated_desc",
]

DEFAULT_LOW_STOCK_THRESHOLD = 5


@dataclass(frozen=True, slots=True)
class ProductRecord:
    """One product joined with its category."""

    id: UUID
    name: str
    sku: str
    description: str | None
    category_id: UUID
    category_name: str
    category_is_active: bool
    purchase_price_paise: int
    selling_price_paise: int
    stock_quantity: int
    low_stock_threshold: int
    image_path: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    @property
    def stock_status(self) -> StockStatus:
        if not self.is_active:
            return "archived"
        if self.stock_quantity == 0:
            return "out"
        if self.stock_quantity <= self.low_stock_threshold:
            return "low"
        return "in"

    @property
    def inventory_value_paise(self) -> int:
        return self.stock_quantity * self.purchase_price_paise

    @property
    def profit_margin_pct(self) -> float | None:
        """Gross margin; ``None`` when the selling price is zero (09-business-rules §3.3)."""
        if self.selling_price_paise == 0:
            return None
        margin = (
            (self.selling_price_paise - self.purchase_price_paise) / self.selling_price_paise * 100
        )
        return round(margin, 2)


@dataclass(frozen=True, slots=True)
class InventorySummaryRecord:
    """Current all-active-product totals; filters do not change this strip."""

    total_products: int
    in_stock: int
    low_stock: int
    out_of_stock: int
    inventory_value_paise: int


@dataclass(frozen=True, slots=True)
class ProductFilters:
    search: str | None
    category_id: UUID | None
    stock: StockFilter | None
    include_archived: bool
    archived_only: bool
    sort: ProductSort
    page: int
    page_size: int


@dataclass(frozen=True, slots=True)
class ProductListResult:
    items: list[ProductRecord]
    total: int
    summary: InventorySummaryRecord


@dataclass(frozen=True, slots=True)
class ProductInsert:
    name: str
    sku: str
    description: str | None
    category_id: UUID
    purchase_price_paise: int
    selling_price_paise: int
    stock_quantity: int
    low_stock_threshold: int
    actor_id: UUID


@dataclass(frozen=True, slots=True)
class ProductUpdateValues:
    name: str
    sku: str
    description: str | None
    category_id: UUID
    purchase_price_paise: int
    selling_price_paise: int
    low_stock_threshold: int
    expected_updated_at: datetime
    actor_id: UUID


@dataclass(frozen=True, slots=True)
class CategoryRecord:
    """One flat category with its active-product count."""

    id: UUID
    name: str
    description: str | None
    is_active: bool
    product_count: int
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class CategoryInsert:
    name: str
    description: str | None
    actor_id: UUID


@dataclass(frozen=True, slots=True)
class CategoryUpdateValues:
    name: str
    description: str | None
    actor_id: UUID


class ProductRepository(Protocol):
    """Persistence boundary used by `CatalogService` and by sales/inventory later."""

    async def list_products(self, filters: ProductFilters) -> ProductListResult: ...

    def iter_for_export(self, filters: ProductFilters) -> AsyncIterator[ProductRecord]: ...

    async def summary(self) -> InventorySummaryRecord: ...

    async def get_by_id(self, product_id: UUID) -> ProductRecord | None: ...

    async def sku_exists(self, sku: str) -> bool: ...

    async def sku_exists_for_other(self, sku: str, product_id: UUID) -> bool: ...

    async def category_exists(self, category_id: UUID) -> bool: ...

    async def default_low_stock_threshold(self) -> int | None: ...

    async def next_sku(self) -> str: ...

    async def insert_product(self, values: ProductInsert) -> ProductRecord | None: ...

    async def update_product(
        self,
        product_id: UUID,
        values: ProductUpdateValues,
    ) -> ProductRecord | None: ...

    async def set_active(
        self,
        product_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_zero_stock: bool = False,
    ) -> ProductRecord | None: ...

    async def set_image_path(
        self,
        product_id: UUID,
        image_path: str | None,
        *,
        actor_id: UUID,
    ) -> ProductRecord | None: ...

    async def insert_opening_stock_movement(
        self,
        *,
        product_id: UUID,
        quantity: int,
        balance_after: int,
        unit_cost_paise: int,
        note: str | None,
        actor_id: UUID,
        actor_name: str,
    ) -> None: ...

    async def lock_by_ids(self, product_ids: Sequence[UUID]) -> list[ProductRecord]: ...


class CategoryRepository(Protocol):
    """Persistence boundary for flat categories (09-business-rules.md §6)."""

    async def list_categories(self, *, include_inactive: bool) -> list[CategoryRecord]: ...

    async def get_by_id(self, category_id: UUID) -> CategoryRecord | None: ...

    async def name_exists(self, name: str, *, exclude_id: UUID | None = None) -> bool: ...

    async def insert_category(self, values: CategoryInsert) -> CategoryRecord | None: ...

    async def update_category(
        self,
        category_id: UUID,
        values: CategoryUpdateValues,
    ) -> CategoryRecord | None: ...

    async def set_active(
        self,
        category_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_no_active_products: bool = False,
    ) -> CategoryRecord | None: ...
