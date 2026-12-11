"""In-memory sales repository for `POST /sales` API tests.

The fake mirrors the repository contract rather than the SQL text. Real locking, unique
constraints and transaction rollback are covered by `test_sales_db.py` against the
disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from tests.catalog_support import BASE_TIME, FakeProductRepository

from app.modules.catalog.models import ProductRecord
from app.modules.sales.models import (
    PaymentMethodRecord,
    SaleInsert,
    SaleItemInsert,
    SaleItemRecord,
    SaleRecord,
)

CASH_ID = UUID("cccccccc-cccc-4ccc-8ccc-ccccccccccc1")
UPI_ID = UUID("cccccccc-cccc-4ccc-8ccc-ccccccccccc2")
CARD_ID = UUID("cccccccc-cccc-4ccc-8ccc-ccccccccccc3")


def make_payment_method(
    payment_method_id: UUID,
    name: str,
    *,
    is_active: bool = True,
) -> PaymentMethodRecord:
    return PaymentMethodRecord(id=payment_method_id, name=name, is_active=is_active)


class FakeSalesRepository:
    """Share the catalogue fake's product rows and keep sales in memory."""

    def __init__(
        self,
        products: FakeProductRepository,
        *payment_methods: PaymentMethodRecord,
    ) -> None:
        self._products = products
        self.payment_methods = {
            method.id: method
            for method in (
                payment_methods
                or (
                    make_payment_method(CASH_ID, "Cash"),
                    make_payment_method(UPI_ID, "UPI"),
                )
            )
        }
        self.sales: dict[UUID, SaleRecord] = {}
        self.next_sale_number = 1
        self._clock = 0

    def _next_timestamp(self) -> datetime:
        self._clock += 1
        return BASE_TIME + timedelta(minutes=self._clock)

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None:
        return self.payment_methods.get(payment_method_id)

    async def lock_products(self, product_ids: Sequence[UUID]) -> list[ProductRecord]:
        return await self._products.lock_by_ids(list(product_ids))

    async def get_by_client_reference(self, client_reference: UUID) -> SaleRecord | None:
        for sale in self.sales.values():
            if sale.client_reference == client_reference:
                return sale
        return None

    async def next_sale_code(self) -> str:
        code = f"RC-{self.next_sale_number:06d}"
        self.next_sale_number += 1
        return code

    async def insert_sale(self, values: SaleInsert) -> SaleRecord:
        record = SaleRecord(
            id=uuid4(),
            sale_code=values.sale_code,
            client_reference=values.client_reference,
            sold_at=values.sold_at,
            status="completed",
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
            created_at=self._next_timestamp(),
            voided_at=None,
            voided_by=None,
            voided_by_name=None,
            void_reason=None,
            items=(),
        )
        self.sales[record.id] = record
        return record

    async def insert_items(
        self,
        sale_id: UUID,
        items: Sequence[SaleItemInsert],
    ) -> tuple[SaleItemRecord, ...]:
        sale = self.sales[sale_id]
        inserted = tuple(
            SaleItemRecord(
                id=uuid4(),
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
            for item in items
        )
        self.sales[sale_id] = _replace_items(sale, inserted)
        return inserted


def _replace_items(
    sale: SaleRecord,
    items: tuple[SaleItemRecord, ...],
) -> SaleRecord:
    return replace(sale, items=items)
