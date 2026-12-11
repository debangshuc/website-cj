"""SQLAlchemy repository for the inventory movement ledger and stock updates.

All methods participate in the caller's transaction; `InventoryService` decides when to
commit. Product rows are locked with `SELECT ... FOR UPDATE` in ascending id order (the
catalogue module owns the lock query) so stock and the balancing movement stay atomic.
"""

from __future__ import annotations

from typing import Any, cast
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.catalog.models import ProductRecord
from app.modules.catalog.repository import SqlProductRepository
from app.modules.catalog.service import lock_products
from app.modules.inventory.models import (
    AdjustmentReason,
    MovementInsert,
    MovementListResult,
    MovementRecord,
    MovementType,
)

# sale_code stays null until BE-SAL-01 creates the sales table; BE-SAL-02 extends this
# query with the join. The response contract already includes the field.
_MOVEMENT_COLUMNS = """
  m.id,
  m.product_id,
  m.movement_type,
  m.quantity_delta,
  m.balance_after,
  m.unit_cost_paise,
  m.reason,
  m.note,
  m.sale_id,
  null::text as sale_code,
  m.created_by_name,
  m.created_at
"""


def _to_movement(row: Any) -> MovementRecord:
    return MovementRecord(
        id=row.id,
        product_id=row.product_id,
        movement_type=cast(MovementType, str(row.movement_type)),
        quantity_delta=int(row.quantity_delta),
        balance_after=int(row.balance_after),
        unit_cost_paise=int(row.unit_cost_paise) if row.unit_cost_paise is not None else None,
        reason=cast(AdjustmentReason, str(row.reason)) if row.reason is not None else None,
        note=str(row.note) if row.note is not None else None,
        sale_id=row.sale_id,
        sale_code=str(row.sale_code) if row.sale_code is not None else None,
        created_by_name=str(row.created_by_name),
        created_at=row.created_at,
    )


class SqlInventoryRepository:
    """Read and write stock movements for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._products = SqlProductRepository(session)

    async def lock_product(self, product_id: UUID) -> ProductRecord | None:
        # The catalogue module owns the `FOR UPDATE` query for stock mutations.
        rows = await lock_products(self._session, [product_id])
        return rows[0] if rows else None

    async def get_product(self, product_id: UUID) -> ProductRecord | None:
        return await self._products.get_by_id(product_id)

    async def apply_stock_change(
        self,
        product_id: UUID,
        *,
        stock_quantity: int,
        purchase_price_paise: int | None,
        actor_id: UUID,
    ) -> ProductRecord | None:
        parameters: dict[str, Any] = {
            "product_id": product_id,
            "stock_quantity": stock_quantity,
            "actor_id": actor_id,
        }
        if purchase_price_paise is None:
            statement = text(
                """
                update public.products
                   set stock_quantity = :stock_quantity,
                       updated_by = :actor_id
                 where id = :product_id
                 returning id
                """
            )
        else:
            parameters["purchase_price_paise"] = purchase_price_paise
            statement = text(
                """
                update public.products
                   set stock_quantity = :stock_quantity,
                       purchase_price_paise = :purchase_price_paise,
                       updated_by = :actor_id
                 where id = :product_id
                 returning id
                """
            )

        result = await self._session.execute(statement, parameters)
        if result.scalar_one_or_none() is None:
            return None
        return await self._products.get_by_id(product_id)

    async def insert_movement(self, values: MovementInsert) -> MovementRecord:
        # Use clock_timestamp() instead of the column default now(): now() is the
        # transaction start time, so under concurrent stock changes two movements
        # can be stored out of application order. Movements are inserted while the
        # product row lock is held, so statement time matches ledger order.
        result = await self._session.execute(
            text(
                """
                insert into public.inventory_movements (
                  product_id,
                  movement_type,
                  quantity_delta,
                  balance_after,
                  unit_cost_paise,
                  reason,
                  note,
                  sale_id,
                  created_by,
                  created_by_name,
                  created_at
                )
                values (
                  :product_id,
                  :movement_type,
                  :quantity_delta,
                  :balance_after,
                  :unit_cost_paise,
                  :reason,
                  :note,
                  :sale_id,
                  :actor_id,
                  :actor_name,
                  clock_timestamp()
                )
                returning id, created_at
                """
            ),
            {
                "product_id": values.product_id,
                "movement_type": values.movement_type,
                "quantity_delta": values.quantity_delta,
                "balance_after": values.balance_after,
                "unit_cost_paise": values.unit_cost_paise,
                "reason": values.reason,
                "note": values.note,
                "sale_id": values.sale_id,
                "actor_id": values.actor_id,
                "actor_name": values.actor_name,
            },
        )
        row = result.mappings().one()
        return MovementRecord(
            id=row.id,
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
            created_at=row.created_at,
        )

    async def list_movements(
        self,
        product_id: UUID,
        *,
        page: int,
        page_size: int,
    ) -> MovementListResult:
        total_result = await self._session.execute(
            text(
                """
                select count(*)
                from public.inventory_movements
                where product_id = :product_id
                """
            ),
            {"product_id": product_id},
        )
        total = int(total_result.scalar_one())

        rows = await self._session.execute(
            text(
                f"""
                select {_MOVEMENT_COLUMNS}
                from public.inventory_movements m
                where m.product_id = :product_id
                order by m.created_at desc, m.id desc
                limit :limit offset :offset
                """
            ),
            {
                "product_id": product_id,
                "limit": page_size,
                "offset": (page - 1) * page_size,
            },
        )
        return MovementListResult(
            items=[_to_movement(row) for row in rows.mappings().all()],
            total=total,
        )
