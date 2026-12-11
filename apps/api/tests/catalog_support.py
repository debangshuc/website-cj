"""In-memory product repository and app wiring for catalogue API tests.

The fake mirrors the repository contract rather than the SQL text. SQL behaviour is
covered by the disposable-PostgreSQL smoke script and, later, the BE-INV-01/SAL suites.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from app.modules.catalog.models import (
    InventorySummaryRecord,
    ProductFilters,
    ProductInsert,
    ProductListResult,
    ProductRecord,
    ProductUpdateValues,
)

APPAREL_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1")
ACCESSORIES_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2")
STATIONERY_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3")

CATEGORIES: dict[UUID, str] = {
    APPAREL_ID: "Apparel",
    ACCESSORIES_ID: "Accessories",
    STATIONERY_ID: "Stationery",
}

BASE_TIME = datetime(2026, 12, 11, 9, 0, tzinfo=UTC)


def make_product(
    *,
    name: str,
    sku: str,
    category_id: UUID = ACCESSORIES_ID,
    description: str | None = None,
    purchase_price_paise: int = 18_000,
    selling_price_paise: int = 39_900,
    stock_quantity: int = 10,
    low_stock_threshold: int = 5,
    is_active: bool = True,
    product_id: UUID | None = None,
    updated_at: datetime | None = None,
) -> ProductRecord:
    return ProductRecord(
        id=product_id or uuid4(),
        name=name,
        sku=sku,
        description=description,
        category_id=category_id,
        category_name=CATEGORIES.get(category_id, "Uncategorized"),
        category_is_active=True,
        purchase_price_paise=purchase_price_paise,
        selling_price_paise=selling_price_paise,
        stock_quantity=stock_quantity,
        low_stock_threshold=low_stock_threshold,
        image_path=None,
        is_active=is_active,
        created_at=BASE_TIME,
        updated_at=updated_at or BASE_TIME,
    )


class FakeProductRepository:
    def __init__(
        self,
        *products: ProductRecord,
        default_low_stock_threshold: int | None = 5,
    ) -> None:
        self.products: dict[UUID, ProductRecord] = {product.id: product for product in products}
        self.categories = dict(CATEGORIES)
        self.default_low_stock_threshold_value = default_low_stock_threshold
        self.next_sku_number = 1
        self.forced_skus: list[str] = []
        self.movements: list[dict[str, Any]] = []
        self._clock = 0

    def _next_timestamp(self) -> datetime:
        self._clock += 1
        return BASE_TIME + timedelta(minutes=self._clock)

    def _find_by_sku(self, sku: str) -> ProductRecord | None:
        wanted = sku.casefold()
        for product in self.products.values():
            if product.sku.casefold() == wanted:
                return product
        return None

    async def list_products(self, filters: ProductFilters) -> ProductListResult:
        rows = self._filtered_rows(filters)
        total = len(rows)
        start = (filters.page - 1) * filters.page_size
        page_rows = rows[start : start + filters.page_size]
        return ProductListResult(
            items=page_rows,
            total=total,
            summary=await self.summary(),
        )

    async def iter_for_export(
        self,
        filters: ProductFilters,
    ) -> AsyncIterator[ProductRecord]:
        for row in self._filtered_rows(filters):
            yield row

    def _filtered_rows(self, filters: ProductFilters) -> list[ProductRecord]:
        rows = list(self.products.values())

        if filters.archived_only:
            rows = [row for row in rows if not row.is_active]
        elif not filters.include_archived:
            rows = [row for row in rows if row.is_active]

        if filters.stock == "in":
            rows = [
                row
                for row in rows
                if row.is_active and row.stock_quantity > row.low_stock_threshold
            ]
        elif filters.stock == "low":
            rows = [
                row
                for row in rows
                if row.is_active and 0 < row.stock_quantity <= row.low_stock_threshold
            ]
        elif filters.stock == "out":
            rows = [row for row in rows if row.is_active and row.stock_quantity == 0]
        elif filters.stock == "archived":
            rows = [row for row in rows if not row.is_active]

        if filters.search is not None:
            term = filters.search.casefold()
            rows = [
                row for row in rows if term in row.name.casefold() or term in row.sku.casefold()
            ]

        if filters.category_id is not None:
            rows = [row for row in rows if row.category_id == filters.category_id]

        return _sort_rows(rows, filters.sort)

    async def summary(self) -> InventorySummaryRecord:
        active = [row for row in self.products.values() if row.is_active]
        return InventorySummaryRecord(
            total_products=len(active),
            in_stock=sum(1 for row in active if row.stock_quantity > row.low_stock_threshold),
            low_stock=sum(1 for row in active if 0 < row.stock_quantity <= row.low_stock_threshold),
            out_of_stock=sum(1 for row in active if row.stock_quantity == 0),
            inventory_value_paise=sum(row.inventory_value_paise for row in active),
        )

    async def get_by_id(self, product_id: UUID) -> ProductRecord | None:
        return self.products.get(product_id)

    async def sku_exists(self, sku: str) -> bool:
        return self._find_by_sku(sku) is not None

    async def sku_exists_for_other(self, sku: str, product_id: UUID) -> bool:
        found = self._find_by_sku(sku)
        return found is not None and found.id != product_id

    async def category_exists(self, category_id: UUID) -> bool:
        return category_id in self.categories

    async def default_low_stock_threshold(self) -> int | None:
        return self.default_low_stock_threshold_value

    async def next_sku(self) -> str:
        if self.forced_skus:
            return self.forced_skus.pop(0)
        sku = f"SKU-{self.next_sku_number:06d}"
        self.next_sku_number += 1
        return sku

    async def insert_product(self, values: ProductInsert) -> ProductRecord | None:
        if self._find_by_sku(values.sku) is not None:
            return None
        record = ProductRecord(
            id=uuid4(),
            name=values.name,
            sku=values.sku,
            description=values.description,
            category_id=values.category_id,
            category_name=self.categories.get(values.category_id, "Uncategorized"),
            category_is_active=True,
            purchase_price_paise=values.purchase_price_paise,
            selling_price_paise=values.selling_price_paise,
            stock_quantity=values.stock_quantity,
            low_stock_threshold=values.low_stock_threshold,
            image_path=None,
            is_active=True,
            created_at=self._next_timestamp(),
            updated_at=BASE_TIME,
        )
        record = replace(record, updated_at=record.created_at)
        self.products[record.id] = record
        return record

    async def update_product(
        self,
        product_id: UUID,
        values: ProductUpdateValues,
    ) -> ProductRecord | None:
        current = self.products.get(product_id)
        if current is None:
            return None
        if values.expected_updated_at != current.updated_at:
            return None
        other = self._find_by_sku(values.sku)
        if other is not None and other.id != product_id:
            return None
        updated = replace(
            current,
            name=values.name,
            sku=values.sku,
            description=values.description,
            category_id=values.category_id,
            category_name=self.categories.get(values.category_id, current.category_name),
            purchase_price_paise=values.purchase_price_paise,
            selling_price_paise=values.selling_price_paise,
            low_stock_threshold=values.low_stock_threshold,
            updated_at=self._next_timestamp(),
        )
        self.products[product_id] = updated
        return updated

    async def set_active(
        self,
        product_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_zero_stock: bool = False,
    ) -> ProductRecord | None:
        current = self.products.get(product_id)
        if current is None:
            return None
        if current.is_active != expected_active:
            return None
        if require_zero_stock and current.stock_quantity != 0:
            return None
        updated = replace(
            current,
            is_active=is_active,
            updated_at=self._next_timestamp(),
        )
        self.products[product_id] = updated
        return updated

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
    ) -> None:
        self.movements.append(
            {
                "product_id": product_id,
                "movement_type": "stock_in",
                "quantity": quantity,
                "balance_after": balance_after,
                "unit_cost_paise": unit_cost_paise,
                "note": note,
                "actor_id": actor_id,
                "actor_name": actor_name,
            }
        )

    async def set_image_path(
        self,
        product_id: UUID,
        image_path: str | None,
        *,
        actor_id: UUID,
    ) -> ProductRecord | None:
        current = self.products.get(product_id)
        if current is None:
            return None
        updated = replace(
            current,
            image_path=image_path,
            updated_at=self._next_timestamp(),
        )
        self.products[product_id] = updated
        return updated

    async def lock_by_ids(self, product_ids: list[UUID]) -> list[ProductRecord]:
        return sorted(
            (
                self.products[product_id]
                for product_id in product_ids
                if product_id in self.products
            ),
            key=lambda row: str(row.id),
        )


def _sort_rows(rows: list[ProductRecord], sort: str) -> list[ProductRecord]:
    if sort == "name_asc":
        return sorted(rows, key=lambda row: (row.name.casefold(), str(row.id)))
    if sort == "name_desc":
        return sorted(rows, key=lambda row: (row.name.casefold(), str(row.id)), reverse=True)
    if sort == "stock_asc":
        return sorted(
            rows,
            key=lambda row: (row.stock_quantity, row.name.casefold(), str(row.id)),
        )
    if sort == "stock_desc":
        return sorted(
            rows,
            key=lambda row: (row.stock_quantity, row.name.casefold(), str(row.id)),
            reverse=True,
        )
    if sort == "price_asc":
        return sorted(
            rows,
            key=lambda row: (row.selling_price_paise, row.name.casefold(), str(row.id)),
        )
    if sort == "price_desc":
        return sorted(
            rows,
            key=lambda row: (row.selling_price_paise, row.name.casefold(), str(row.id)),
            reverse=True,
        )
    return sorted(rows, key=lambda row: (row.updated_at, str(row.id)), reverse=True)


class FakeSession:
    """Only the methods the catalogue service and activity writer use."""

    def __init__(self) -> None:
        self.in_transaction_value = True
        self.commits = 0
        self.rollbacks = 0
        self.activity: list[dict[str, Any]] = []

    def in_transaction(self) -> bool:
        return self.in_transaction_value

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1

    async def execute(self, statement: Any, parameters: dict[str, Any] | None = None) -> None:
        if parameters is not None and "action" in parameters:
            self.activity.append(dict(parameters))
