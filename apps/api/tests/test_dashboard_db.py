"""Opt-in PostgreSQL integration test for dashboard aggregates (BE-INS-01).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The test proves the
real IST boundaries, void exclusion from every aggregate, current inventory metrics,
zero-filled trend buckets, recent-sale ordering, line-snapshot best sellers and null
comparison deltas. It never points at the hosted Supabase project.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator, Sequence
from datetime import date, datetime
from uuid import UUID, uuid4

import pytest
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.auth import CurrentUser
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.insights.repository import SqlDashboardRepository
from app.modules.insights.service import DashboardService
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.sales.repository import SqlSalesRepository
from app.modules.sales.schemas import SaleCreate, SaleLineCreate
from app.modules.sales.service import SalesService

DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
ALLOW_DESTRUCTIVE = os.environ.get("ALLOW_DESTRUCTIVE_TESTS") == "true"

pytestmark = pytest.mark.skipif(
    not DATABASE_URL or not ALLOW_DESTRUCTIVE,
    reason=(
        "Set TEST_DATABASE_URL and ALLOW_DESTRUCTIVE_TESTS=true after applying migrations "
        "to the disposable local PostgreSQL 18 cluster."
    ),
)


def _sales_service(session: AsyncSession) -> SalesService:
    return SalesService(
        SqlSalesRepository(session),
        SqlInventoryRepository(session),
        session,
    )


def _user(actor_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name="Local Dashboard Test",
        role="owner",
        is_active=True,
    )


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    await session.commit()


async def _payment_method_id(session: AsyncSession, name: str) -> UUID:
    result = await session.execute(
        text("select id from public.payment_methods where name = :name"),
        {"name": name},
    )
    return UUID(str(result.scalar_one()))


async def _seed_product(
    session: AsyncSession,
    *,
    actor_id: UUID,
    run: str,
    suffix: str,
    stock: int,
    purchase_price_paise: int,
    selling_price_paise: int,
) -> UUID:
    category_id = (
        await session.execute(text("select id from public.categories where name = 'Uncategorized'"))
    ).scalar_one()
    repository = SqlProductRepository(session)
    record = await repository.insert_product(
        ProductInsert(
            name=f"DBTEST Dashboard {run} {suffix}",
            sku=f"DBDASH-{run}-{suffix}",
            description=None,
            category_id=category_id,
            purchase_price_paise=purchase_price_paise,
            selling_price_paise=selling_price_paise,
            stock_quantity=stock,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert record is not None
    await repository.insert_opening_stock_movement(
        product_id=record.id,
        quantity=stock,
        balance_after=stock,
        unit_cost_paise=purchase_price_paise,
        note="Opening count",
        actor_id=actor_id,
        actor_name="Local Dashboard Test",
    )
    await session.commit()
    return record.id


async def _create_sale(
    session: AsyncSession,
    user: CurrentUser,
    *,
    payment_method_id: UUID,
    sold_at: str,
    items: Sequence[tuple[UUID, int]],
    customer_name: str | None = None,
) -> UUID:
    payload = SaleCreate(
        client_reference=uuid4(),
        sold_at=datetime.fromisoformat(sold_at),
        payment_method_id=payment_method_id,
        customer_name=customer_name,
        customer_phone=None,
        note=None,
        items=[
            SaleLineCreate(product_id=product_id, quantity=quantity)
            for product_id, quantity in items
        ],
    )
    result = await _sales_service(session).create_sale(user, payload)
    return result.sale.id


async def _cleanup(
    session: AsyncSession,
    *,
    actor_id: UUID,
    product_ids: Sequence[UUID],
) -> None:
    await session.execute(
        text("delete from public.activity_log where actor_id = :actor_id"),
        {"actor_id": actor_id},
    )
    if product_ids:
        await session.execute(
            text(
                "delete from public.inventory_movements where product_id in :product_ids"
            ).bindparams(bindparam("product_ids", expanding=True)),
            {"product_ids": list(product_ids)},
        )
    await session.execute(
        text("delete from public.sales where created_by = :actor_id"),
        {"actor_id": actor_id},
    )
    if product_ids:
        await session.execute(
            text("delete from public.products where id in :product_ids").bindparams(
                bindparam("product_ids", expanding=True)
            ),
            {"product_ids": list(product_ids)},
        )
    await session.execute(
        text("delete from auth.users where id = :actor_id"),
        {"actor_id": actor_id},
    )
    await session.commit()


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    assert os.environ.get("APP_ENV") == "test"
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    async with AsyncSession(bind=engine, expire_on_commit=False) as db_session:
        try:
            yield db_session
        finally:
            await db_session.close()
    await engine.dispose()


async def test_dashboard_aggregates_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    pin_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="PIN",
        stock=50,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    tee_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="TEE",
        stock=50,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    user = _user(actor_id)

    try:
        upi = await _payment_method_id(session, "UPI")

        # 00:15 and 23:45 IST are inside 10 Dec; exactly 00:00 IST on 11 Dec is not.
        early = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-10T00:15:00+05:30",
            items=[(pin_id, 2)],
            customer_name="Early Boundary",
        )
        late = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-10T23:45:00+05:30",
            items=[(tee_id, 1)],
            customer_name="Late Boundary",
        )
        next_day = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-11T00:00:00+05:30",
            items=[(pin_id, 1)],
            customer_name="Next Day",
        )
        voided = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-10T12:00:00+05:30",
            items=[(tee_id, 3)],
            customer_name="Voided Buyer",
        )
        await session.execute(
            text(
                """
                update public.sales
                set status = 'void',
                    voided_at = now(),
                    voided_by = :actor_id,
                    voided_by_name = 'Local Dashboard Test',
                    void_reason = 'Wrong quantity entered'
                where id = :sale_id
                """
            ),
            {"actor_id": actor_id, "sale_id": voided},
        )

        # Current stock is deliberately different from the sold quantities: the
        # dashboard inventory card reads current balances, not the range.
        await session.execute(
            text("update public.products set stock_quantity = :stock where id = :product_id"),
            {"stock": 2, "product_id": pin_id},
        )
        await session.execute(
            text("update public.products set stock_quantity = :stock where id = :product_id"),
            {"stock": 0, "product_id": tee_id},
        )
        await session.commit()

        repository = SqlDashboardRepository(session)
        service = DashboardService(repository)
        data = await service.get_dashboard(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            compare=True,
        )

        assert data.range.from_date == date(2026, 12, 10)
        assert data.range.to_date == date(2026, 12, 10)
        assert data.current.sales_count == 2
        assert data.current.units_sold == 3
        assert data.current.revenue_paise == 79_800 + 12_900
        assert data.current.cogs_paise == 36_000 + 4_000
        assert data.current.gross_profit_paise == 43_800 + 8_900

        assert len(data.trend) == 1
        assert data.trend[0].bucket == date(2026, 12, 10)
        assert data.trend[0].sales_count == 2
        assert data.trend[0].units_sold == 3
        assert data.trend[0].revenue_paise == 92_700
        assert data.trend[0].profit_paise == 52_700

        assert data.inventory.metrics.total_products == 2
        assert data.inventory.metrics.available_stock_units == 2
        assert data.inventory.metrics.low_stock_count == 1
        assert data.inventory.metrics.out_of_stock_count == 1
        assert data.inventory.metrics.inventory_value_paise == 36_000
        assert data.inventory.low_stock_total == 2
        assert [item.stock_status for item in data.inventory.low_stock_items] == ["out", "low"]

        # Recent sales ignore the selected range, newest first, but never show a void.
        assert [row.id for row in data.recent_sales] == [next_day, late, early]
        assert voided not in {row.id for row in data.recent_sales}

        # Best sellers use line snapshots and exclude the voided 3 units of the tee.
        best = {row.product_id: row for row in data.best_sellers}
        assert best[pin_id].units_sold == 2
        assert best[pin_id].revenue_paise == 79_800
        assert best[pin_id].profit_paise == 43_800
        assert best[pin_id].name == f"DBTEST Dashboard {run} PIN"
        assert best[tee_id].units_sold == 1
        assert best[tee_id].revenue_paise == 12_900
        assert list(best) == [pin_id, tee_id]

        # No prior sales: comparison deltas are null, not infinite or 100%.
        assert data.previous is not None
        assert data.previous.sales_count == 0
        assert data.deltas is not None
        assert data.deltas.revenue_pct is None
        assert data.deltas.gross_profit_pct is None
        assert data.deltas.units_sold_pct is None
        assert data.deltas.sales_count_pct is None

        # An empty range still returns zeros and the same *current* inventory.
        empty = await service.get_dashboard(
            user,
            from_date=date(2025, 1, 1),
            to_date=date(2025, 1, 3),
            compare=False,
        )
        assert empty.current.revenue_paise == 0
        assert empty.current.sales_count == 0
        assert empty.current.units_sold == 0
        assert len(empty.trend) == 3
        assert all(bucket.sales_count == 0 for bucket in empty.trend)
        assert empty.inventory.metrics == data.inventory.metrics
        assert empty.deltas is None
        assert empty.best_sellers == []

        # The line snapshot survives a later product rename.
        await session.execute(
            text("update public.products set name = :name where id = :product_id"),
            {"name": "Renamed After Sale", "product_id": pin_id},
        )
        await session.commit()
        renamed = await service.get_dashboard(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            compare=False,
        )
        renamed_pin = next(row for row in renamed.best_sellers if row.product_id == pin_id)
        assert renamed_pin.name == f"DBTEST Dashboard {run} PIN"
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[pin_id, tee_id])
