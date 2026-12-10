"""Inventory service: stock-in, adjustments, movement history and sale hooks.

Every stock mutation is one transaction: lock the product row, compute the new balance,
reject a negative result, update the product (cost only on stock-in), append exactly one
movement and write the activity entry. Transfers are serialized by the row lock
(09-business-rules.md §4, §12).
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import Literal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.modules.catalog.models import ProductRecord
from app.modules.inventory.models import (
    InventoryRepository,
    MovementInsert,
    MovementRecord,
    SaleMovementLine,
)
from app.modules.inventory.schemas import AdjustmentRequest, StockInRequest

_VALID_PAGE_SIZES = frozenset({10, 25, 50, 100})


class InventoryService:
    """Application service for stock movements."""

    def __init__(
        self,
        repository: InventoryRepository,
        session: AsyncSession,
        *,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._repository = repository
        self._session = session
        self._activity = activity or SqlActivityWriter(session)

    @asynccontextmanager
    async def _mutation(self) -> AsyncIterator[None]:
        """Commit a unit of work, roll back on any failure, then re-raise."""
        try:
            yield
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def stock_in(
        self,
        user: CurrentUser,
        product_id: UUID,
        payload: StockInRequest,
    ) -> tuple[ProductRecord, MovementRecord]:
        async with self._mutation():
            product = await self._lock_active_product(product_id)
            new_balance = product.stock_quantity + payload.quantity

            updated = await self._repository.apply_stock_change(
                product_id,
                stock_quantity=new_balance,
                purchase_price_paise=payload.unit_cost_paise,
                actor_id=user.id,
            )
            if updated is None:
                raise ApiError("NOT_FOUND", "Product not found.")

            movement = await self._repository.insert_movement(
                MovementInsert(
                    product_id=product_id,
                    movement_type="stock_in",
                    quantity_delta=payload.quantity,
                    balance_after=new_balance,
                    unit_cost_paise=payload.unit_cost_paise,
                    reason=None,
                    note=payload.note,
                    sale_id=None,
                    actor_id=user.id,
                    actor_name=user.full_name,
                )
            )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.stock_in",
                    entity_type="product",
                    entity_id=updated.id,
                    summary=f"Stocked in {payload.quantity} of {updated.name} ({updated.sku})",
                    metadata={
                        "sku": updated.sku,
                        "quantity": payload.quantity,
                        "unit_cost_paise": payload.unit_cost_paise,
                        "balance_after": new_balance,
                    },
                )
            )
        return updated, movement

    async def adjust(
        self,
        user: CurrentUser,
        product_id: UUID,
        payload: AdjustmentRequest,
    ) -> tuple[ProductRecord, MovementRecord]:
        async with self._mutation():
            product = await self._lock_active_product(product_id)
            new_balance = product.stock_quantity + payload.quantity_delta
            if new_balance < 0:
                raise ApiError("INSUFFICIENT_STOCK", "Stock cannot go below zero.")

            updated = await self._repository.apply_stock_change(
                product_id,
                stock_quantity=new_balance,
                purchase_price_paise=None,
                actor_id=user.id,
            )
            if updated is None:
                raise ApiError("NOT_FOUND", "Product not found.")

            movement = await self._repository.insert_movement(
                MovementInsert(
                    product_id=product_id,
                    movement_type="adjustment",
                    quantity_delta=payload.quantity_delta,
                    balance_after=new_balance,
                    unit_cost_paise=None,
                    reason=payload.reason,
                    note=payload.note,
                    sale_id=None,
                    actor_id=user.id,
                    actor_name=user.full_name,
                )
            )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.adjusted",
                    entity_type="product",
                    entity_id=updated.id,
                    summary=(
                        f"Adjusted {updated.name} ({updated.sku}) by {payload.quantity_delta:+d}"
                    ),
                    metadata={
                        "sku": updated.sku,
                        "quantity_delta": payload.quantity_delta,
                        "reason": payload.reason,
                        "balance_after": new_balance,
                    },
                )
            )
        return updated, movement

    async def list_movements(
        self,
        product_id: UUID,
        *,
        page: int,
        page_size: int,
    ) -> tuple[list[MovementRecord], int]:
        if page_size not in _VALID_PAGE_SIZES:
            raise ApiError("VALIDATION_ERROR", "Choose a page size of 10, 25, 50 or 100.")
        if await self._repository.get_product(product_id) is None:
            raise ApiError("NOT_FOUND", "Product not found.")

        result = await self._repository.list_movements(
            product_id,
            page=page,
            page_size=page_size,
        )
        return result.items, result.total

    async def apply_sale_movements(
        self,
        *,
        sale_id: UUID,
        user: CurrentUser,
        lines: Sequence[SaleMovementLine],
    ) -> list[MovementRecord]:
        """Append the negative sale movements for already-locked products.

        The sales service owns the stock update and passes the resulting balance. This
        helper only writes ledger rows and does not commit, so it composes inside the
        caller's transaction (BE-SAL-01).
        """
        return await self._insert_sale_side_movements(
            movement_type="sale",
            sale_id=sale_id,
            user=user,
            lines=lines,
        )

    async def apply_void_movements(
        self,
        *,
        sale_id: UUID,
        user: CurrentUser,
        lines: Sequence[SaleMovementLine],
    ) -> list[MovementRecord]:
        """Append the positive void movements for already-locked products (BE-SAL-03)."""
        return await self._insert_sale_side_movements(
            movement_type="void",
            sale_id=sale_id,
            user=user,
            lines=lines,
        )

    async def _insert_sale_side_movements(
        self,
        *,
        movement_type: Literal["sale", "void"],
        sale_id: UUID,
        user: CurrentUser,
        lines: Sequence[SaleMovementLine],
    ) -> list[MovementRecord]:
        inserted: list[MovementRecord] = []
        for line in lines:
            if line.quantity <= 0:
                raise ValueError("Sale movement quantities must be positive.")
            if line.balance_after < 0:
                raise ValueError("A movement balance cannot be negative.")
            delta = -line.quantity if movement_type == "sale" else line.quantity
            inserted.append(
                await self._repository.insert_movement(
                    MovementInsert(
                        product_id=line.product_id,
                        movement_type=movement_type,
                        quantity_delta=delta,
                        balance_after=line.balance_after,
                        unit_cost_paise=None,
                        reason=None,
                        note=None,
                        sale_id=sale_id,
                        actor_id=user.id,
                        actor_name=user.full_name,
                    )
                )
            )
        return inserted

    async def _lock_active_product(self, product_id: UUID) -> ProductRecord:
        product = await self._repository.lock_product(product_id)
        if product is None:
            raise ApiError("NOT_FOUND", "Product not found.")
        if not product.is_active:
            raise ApiError("PRODUCT_ARCHIVED", "Archived products cannot be restocked or adjusted.")
        return product
