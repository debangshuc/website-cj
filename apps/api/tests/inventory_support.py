"""In-memory inventory repository and app wiring for stock API tests.

The fake mirrors the repository contract rather than the SQL text. SQL and row-lock
behaviour are covered by the opt-in PostgreSQL test in `test_inventory_db.py`.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from tests.catalog_support import BASE_TIME, FakeProductRepository

from app.modules.catalog.models import ProductRecord
from app.modules.inventory.models import (
    MovementInsert,
    MovementListResult,
    MovementRecord,
)


class FakeInventoryRepository:
    """Share the catalogue fake's product rows and append movements in memory."""

    def __init__(self, products: FakeProductRepository) -> None:
        self._products = products
        self.movements: list[MovementRecord] = []
        self._clock = 0

    def _next_timestamp(self) -> datetime:
        self._clock += 1
        return BASE_TIME + timedelta(minutes=self._clock)

    async def lock_product(self, product_id: UUID) -> ProductRecord | None:
        return self._products.products.get(product_id)

    async def get_product(self, product_id: UUID) -> ProductRecord | None:
        return self._products.products.get(product_id)

    async def apply_stock_change(
        self,
        product_id: UUID,
        *,
        stock_quantity: int,
        purchase_price_paise: int | None,
        actor_id: UUID,
    ) -> ProductRecord | None:
        current = self._products.products.get(product_id)
        if current is None:
            return None
        updated = replace(
            current,
            stock_quantity=stock_quantity,
            purchase_price_paise=(
                purchase_price_paise
                if purchase_price_paise is not None
                else current.purchase_price_paise
            ),
            updated_at=self._next_timestamp(),
        )
        self._products.products[product_id] = updated
        return updated

    async def insert_movement(self, values: MovementInsert) -> MovementRecord:
        record = MovementRecord(
            id=uuid4(),
            product_id=values.product_id,
            movement_type=values.movement_type,
            quantity_delta=values.quantity_delta,
            balance_after=values.balance_after,
            unit_cost_paise=values.unit_cost_paise,
            reason=values.reason,
            note=values.note,
            sale_id=values.sale_id,
            sale_code=None,
            created_by_name=values.actor_name,
            created_at=self._next_timestamp(),
        )
        self.movements.append(record)
        return record

    async def list_movements(
        self,
        product_id: UUID,
        *,
        page: int,
        page_size: int,
    ) -> MovementListResult:
        rows = [row for row in self.movements if row.product_id == product_id]
        rows.sort(key=lambda row: (row.created_at, str(row.id)), reverse=True)
        start = (page - 1) * page_size
        return MovementListResult(
            items=rows[start : start + page_size],
            total=len(rows),
        )
