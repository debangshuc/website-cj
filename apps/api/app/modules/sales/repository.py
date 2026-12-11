"""SQLAlchemy repository for `public.sales` and `public.sale_items`.

Every method participates in the caller's transaction; `SalesService` decides when to
commit so the sale, its lines, the stock update, the ledger rows and the activity entry
stay atomic (05-data-model.md §7.1).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.catalog.models import ProductRecord
from app.modules.catalog.service import lock_products as catalogue_lock_products
from app.modules.sales.models import (
    PaymentMethodRecord,
    SaleInsert,
    SaleItemInsert,
    SaleItemRecord,
    SaleRecord,
    SaleStatus,
)

_SALE_COLUMNS = """
  s.id,
  s.sale_code,
  s.client_reference,
  s.sold_at,
  s.status,
  s.payment_method_id,
  s.payment_method_name::text as payment_method_name,
  s.customer_name,
  s.customer_phone,
  s.note,
  s.subtotal_paise,
  s.total_paise,
  s.total_cost_paise,
  s.gross_profit_paise,
  s.created_by,
  s.created_by_name,
  s.created_at,
  s.voided_at,
  s.voided_by,
  s.voided_by_name,
  s.void_reason
"""

_ITEM_COLUMNS = """
  i.id,
  i.sale_id,
  i.product_id,
  i.product_name,
  i.sku::text as sku,
  i.quantity,
  i.unit_price_paise,
  i.unit_cost_paise,
  i.line_total_paise,
  i.line_cost_paise,
  i.line_profit_paise
"""

_SELECT_SALE = text(f"select {_SALE_COLUMNS} from public.sales s where s.id = :sale_id")

_SELECT_SALE_BY_REFERENCE = text(
    f"select {_SALE_COLUMNS} from public.sales s where s.client_reference = :client_reference"
)

_SELECT_ITEMS = text(
    f"""
    select {_ITEM_COLUMNS}
    from public.sale_items i
    where i.sale_id = :sale_id
    order by i.product_id
    """
)


def _to_item(row: Any) -> SaleItemRecord:
    return SaleItemRecord(
        id=row.id,
        sale_id=row.sale_id,
        product_id=row.product_id,
        product_name=str(row.product_name),
        sku=str(row.sku),
        quantity=int(row.quantity),
        unit_price_paise=int(row.unit_price_paise),
        unit_cost_paise=int(row.unit_cost_paise),
        line_total_paise=int(row.line_total_paise),
        line_cost_paise=int(row.line_cost_paise),
        line_profit_paise=int(row.line_profit_paise),
    )


def _to_sale(row: Any, items: Sequence[SaleItemRecord]) -> SaleRecord:
    return SaleRecord(
        id=row.id,
        sale_code=str(row.sale_code),
        client_reference=row.client_reference,
        sold_at=row.sold_at,
        status=cast(SaleStatus, str(row.status)),
        payment_method_id=row.payment_method_id,
        payment_method_name=str(row.payment_method_name),
        customer_name=str(row.customer_name) if row.customer_name is not None else None,
        customer_phone=str(row.customer_phone) if row.customer_phone is not None else None,
        note=str(row.note) if row.note is not None else None,
        subtotal_paise=int(row.subtotal_paise),
        total_paise=int(row.total_paise),
        total_cost_paise=int(row.total_cost_paise),
        gross_profit_paise=int(row.gross_profit_paise),
        created_by=row.created_by,
        created_by_name=str(row.created_by_name),
        created_at=row.created_at,
        voided_at=row.voided_at,
        voided_by=row.voided_by,
        voided_by_name=str(row.voided_by_name) if row.voided_by_name is not None else None,
        void_reason=str(row.void_reason) if row.void_reason is not None else None,
        items=tuple(items),
    )


class SqlSalesRepository:
    """Read and write sales for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None:
        result = await self._session.execute(
            text(
                """
                select id, name::text as name, is_active
                from public.payment_methods
                where id = :payment_method_id
                """
            ),
            {"payment_method_id": payment_method_id},
        )
        row = result.mappings().one_or_none()
        if row is None:
            return None
        return PaymentMethodRecord(
            id=row.id,
            name=str(row.name),
            is_active=bool(row.is_active),
        )

    async def lock_products(self, product_ids: Sequence[UUID]) -> list[ProductRecord]:
        """Lock products in ascending id order; see 05-data-model.md §7.1."""
        return await catalogue_lock_products(self._session, product_ids)

    async def get_by_id(self, sale_id: UUID) -> SaleRecord | None:
        result = await self._session.execute(_SELECT_SALE, {"sale_id": sale_id})
        row = result.mappings().one_or_none()
        if row is None:
            return None
        return _to_sale(row, await self._items(sale_id))

    async def get_by_client_reference(self, client_reference: UUID) -> SaleRecord | None:
        result = await self._session.execute(
            _SELECT_SALE_BY_REFERENCE,
            {"client_reference": client_reference},
        )
        row = result.mappings().one_or_none()
        if row is None:
            return None
        return _to_sale(row, await self._items(row.id))

    async def next_sale_code(self) -> str:
        result = await self._session.execute(
            text("select 'RC-' || lpad(nextval('public.sale_code_seq')::text, 6, '0')")
        )
        return str(result.scalar_one())

    async def insert_sale(self, values: SaleInsert) -> SaleRecord:
        result = await self._session.execute(
            text(
                """
                insert into public.sales (
                  sale_code,
                  client_reference,
                  sold_at,
                  payment_method_id,
                  payment_method_name,
                  customer_name,
                  customer_phone,
                  note,
                  subtotal_paise,
                  total_paise,
                  total_cost_paise,
                  gross_profit_paise,
                  created_by,
                  created_by_name
                )
                values (
                  :sale_code,
                  :client_reference,
                  :sold_at,
                  :payment_method_id,
                  :payment_method_name,
                  :customer_name,
                  :customer_phone,
                  :note,
                  :subtotal_paise,
                  :total_paise,
                  :total_cost_paise,
                  :gross_profit_paise,
                  :actor_id,
                  :actor_name
                )
                returning id, status, created_at
                """
            ),
            {
                "sale_code": values.sale_code,
                "client_reference": values.client_reference,
                "sold_at": values.sold_at,
                "payment_method_id": values.payment_method_id,
                "payment_method_name": values.payment_method_name,
                "customer_name": values.customer_name,
                "customer_phone": values.customer_phone,
                "note": values.note,
                "subtotal_paise": values.subtotal_paise,
                "total_paise": values.total_paise,
                "total_cost_paise": values.total_cost_paise,
                "gross_profit_paise": values.gross_profit_paise,
                "actor_id": values.actor_id,
                "actor_name": values.actor_name,
            },
        )
        row = result.mappings().one()
        return SaleRecord(
            id=row.id,
            sale_code=values.sale_code,
            client_reference=values.client_reference,
            sold_at=values.sold_at,
            status=cast(SaleStatus, str(row.status)),
            payment_method_id=values.payment_method_id,
            payment_method_name=values.payment_method_name,
            customer_name=values.customer_name,
            customer_phone=values.customer_phone,
            note=values.note,
            subtotal_paise=values.subtotal_paise,
            total_paise=values.total_paise,
            total_cost_paise=values.total_cost_paise,
            gross_profit_paise=values.gross_profit_paise,
            created_by=values.actor_id,
            created_by_name=values.actor_name,
            created_at=row.created_at,
            voided_at=None,
            voided_by=None,
            voided_by_name=None,
            void_reason=None,
            items=(),
        )

    async def insert_items(
        self,
        sale_id: UUID,
        items: Sequence[SaleItemInsert],
    ) -> tuple[SaleItemRecord, ...]:
        inserted: list[SaleItemRecord] = []
        for item in items:
            result = await self._session.execute(
                text(
                    """
                    insert into public.sale_items (
                      sale_id,
                      product_id,
                      product_name,
                      sku,
                      quantity,
                      unit_price_paise,
                      unit_cost_paise,
                      line_total_paise,
                      line_cost_paise,
                      line_profit_paise
                    )
                    values (
                      :sale_id,
                      :product_id,
                      :product_name,
                      :sku,
                      :quantity,
                      :unit_price_paise,
                      :unit_cost_paise,
                      :line_total_paise,
                      :line_cost_paise,
                      :line_profit_paise
                    )
                    returning id
                    """
                ),
                {
                    "sale_id": sale_id,
                    "product_id": item.product_id,
                    "product_name": item.product_name,
                    "sku": item.sku,
                    "quantity": item.quantity,
                    "unit_price_paise": item.unit_price_paise,
                    "unit_cost_paise": item.unit_cost_paise,
                    "line_total_paise": item.line_total_paise,
                    "line_cost_paise": item.line_cost_paise,
                    "line_profit_paise": item.line_profit_paise,
                },
            )
            inserted.append(
                SaleItemRecord(
                    id=result.scalar_one(),
                    sale_id=sale_id,
                    product_id=item.product_id,
                    product_name=item.product_name,
                    sku=item.sku,
                    quantity=item.quantity,
                    unit_price_paise=item.unit_price_paise,
                    unit_cost_paise=item.unit_cost_paise,
                    line_total_paise=item.line_total_paise,
                    line_cost_paise=item.line_cost_paise,
                    line_profit_paise=item.line_profit_paise,
                )
            )
        return tuple(inserted)

    async def _items(self, sale_id: UUID) -> list[SaleItemRecord]:
        result = await self._session.execute(_SELECT_ITEMS, {"sale_id": sale_id})
        return [_to_item(row) for row in result.mappings().all()]
