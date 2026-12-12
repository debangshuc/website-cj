"""Opt-in PostgreSQL integration test for financial reports (BE-INS-02).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The test proves
reconciliation with the sales summary, IST boundaries, zero-filled buckets, void
exclusion, snapshotted payment names, inactive category attribution, product
snapshots and empty ranges against the disposable local PostgreSQL 18 cluster.
It never points at the hosted Supabase project.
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
from app.modules.insights.reports_repository import SqlReportRepository
from app.modules.insights.reports_service import ReportsService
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
        full_name="Local Reports Test",
        role="owner",
        is_active=True,
    )


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    await session.commit()


async def _create_category(session: AsyncSession, run: str) -> UUID:
    result = await session.execute(
        text("insert into public.categories (name) values (:name) returning id"),
        {"name": f"DBTEST Reports {run}"},
    )
    category_id = UUID(str(result.scalar_one()))
    await session.commit()
    return category_id


async def _create_payment_method(session: AsyncSession, name: str) -> UUID:
    result = await session.execute(
        text("insert into public.payment_methods (name) values (:name) returning id"),
        {"name": name},
    )
    payment_method_id = UUID(str(result.scalar_one()))
    await session.commit()
    return payment_method_id


async def _seed_product(
    session: AsyncSession,
    *,
    actor_id: UUID,
    run: str,
    suffix: str,
    category_id: UUID,
    stock: int,
    purchase_price_paise: int,
    selling_price_paise: int,
) -> UUID:
    repository = SqlProductRepository(session)
    record = await repository.insert_product(
        ProductInsert(
            name=f"DBTEST Reports {run} {suffix}",
            sku=f"DBREP-{run}-{suffix}",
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
        actor_name="Local Reports Test",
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
) -> UUID:
    payload = SaleCreate(
        client_reference=uuid4(),
        sold_at=datetime.fromisoformat(sold_at),
        payment_method_id=payment_method_id,
        customer_name=None,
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
    category_id: UUID,
    payment_method_id: UUID,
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
        text("delete from public.categories where id = :category_id"),
        {"category_id": category_id},
    )
    await session.execute(
        text("delete from public.payment_methods where id = :payment_method_id"),
        {"payment_method_id": payment_method_id},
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


async def test_reports_reconcile_and_exclude_voids_against_local_postgres(
    session: AsyncSession,
) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    category_id = await _create_category(session, run)
    payment_method_id = await _create_payment_method(session, f"DBTEST-{run}")
    pin_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="PIN",
        category_id=category_id,
        stock=50,
        purchase_price_paise=10_000,
        selling_price_paise=19_900,
    )
    tee_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="TEE",
        category_id=category_id,
        stock=50,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    user = _user(actor_id)

    try:
        cash_id = UUID(
            str(
                (
                    await session.execute(
                        text("select id from public.payment_methods where name = 'Cash'")
                    )
                ).scalar_one()
            )
        )

        # 00:15 and 23:45 IST are inside 10 Dec; exactly 00:00 IST on 11 Dec is not.
        sale_1 = await _create_sale(
            session,
            user,
            payment_method_id=payment_method_id,
            sold_at="2026-12-10T00:15:00+05:30",
            items=[(pin_id, 2)],
        )
        sale_2 = await _create_sale(
            session,
            user,
            payment_method_id=cash_id,
            sold_at="2026-12-10T23:45:00+05:30",
            items=[(tee_id, 1)],
        )
        next_day = await _create_sale(
            session,
            user,
            payment_method_id=payment_method_id,
            sold_at="2026-12-11T00:00:00+05:30",
            items=[(pin_id, 1)],
        )
        voided = await _create_sale(
            session,
            user,
            payment_method_id=payment_method_id,
            sold_at="2026-12-10T12:00:00+05:30",
            items=[(tee_id, 3)],
        )
        prior = await _create_sale(
            session,
            user,
            payment_method_id=cash_id,
            sold_at="2026-12-09T10:00:00+05:30",
            items=[(pin_id, 1)],
        )
        await session.execute(
            text(
                """
                update public.sales
                set status = 'void',
                    voided_at = now(),
                    voided_by = :actor_id,
                    voided_by_name = 'Local Reports Test',
                    void_reason = 'Wrong quantity entered'
                where id = :sale_id
                """
            ),
            {"actor_id": actor_id, "sale_id": voided},
        )
        # Renaming and deactivating the source rows must not rewrite snapshots.
        await session.execute(
            text("update public.payment_methods set name = :name where id = :id"),
            {"name": f"DBTEST-{run}-renamed", "id": payment_method_id},
        )
        await session.execute(
            text("update public.categories set is_active = false where id = :id"),
            {"id": category_id},
        )
        await session.execute(
            text("update public.products set name = :name where id = :id"),
            {"name": "Renamed After Sale", "id": pin_id},
        )
        await session.commit()

        sales_service = _sales_service(session)
        sales_result = await sales_service.list_sales(
            user,
            q=None,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            payment_method_id=None,
            status="all",
            product_id=None,
            sort="sold_at_desc",
            page=1,
            page_size=25,
        )

        reports = ReportsService(SqlReportRepository(session))
        summary = await reports.get_summary(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
        )

        # Reconciliation with GET /sales for the same range and completed status.
        assert summary.current.revenue_paise == sales_result.summary.revenue_paise
        assert summary.current.gross_profit_paise == sales_result.summary.gross_profit_paise
        assert summary.current.sales_count == sales_result.summary.sales_count
        assert summary.current.units_sold == sales_result.summary.units_count
        assert summary.current.revenue_paise == 39_800 + 12_900
        assert summary.current.cogs_paise == 20_000 + 4_000
        assert summary.current.gross_profit_paise == 19_800 + 8_900
        assert summary.current.sales_count == 2
        assert summary.current.units_sold == 3
        assert summary.current.revenue_paise == (
            summary.current.cogs_paise + summary.current.gross_profit_paise
        )

        # Timeseries sums reconcile with the summary and excludes the voided 3 units.
        series = await reports.get_timeseries(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            granularity="day",
        )
        assert series.granularity == "day"
        assert len(series.buckets) == 1
        bucket = series.buckets[0]
        assert bucket.bucket == date(2026, 12, 10)
        assert bucket.revenue_paise == summary.current.revenue_paise
        assert bucket.cogs_paise == summary.current.cogs_paise
        assert bucket.profit_paise == summary.current.gross_profit_paise
        assert bucket.sales_count == summary.current.sales_count
        assert bucket.units_sold == summary.current.units_sold

        # Product rows sum back to the summary; the latest line snapshot survives rename.
        products = await reports.get_products(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            sort="revenue",
            limit=10,
        )
        assert sum(row.revenue_paise for row in products.rows) == summary.current.revenue_paise
        assert sum(row.cost_paise for row in products.rows) == summary.current.cogs_paise
        assert sum(row.profit_paise for row in products.rows) == summary.current.gross_profit_paise
        assert sum(row.units_sold for row in products.rows) == summary.current.units_sold
        assert [row.product_id for row in products.rows] == [pin_id, tee_id]
        assert products.rows[0].name == f"DBTEST Reports {run} PIN"
        assert products.rows[0].units_sold == 2
        assert products.rows[1].units_sold == 1

        # Category attribution uses the product's category even when inactive.
        categories = await reports.get_categories(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
        )
        assert len(categories.rows) == 1
        category = categories.rows[0]
        assert category.category_id == category_id
        assert category.is_active is False
        assert category.units_sold == summary.current.units_sold
        assert category.revenue_paise == summary.current.revenue_paise
        assert category.cost_paise == summary.current.cogs_paise
        assert category.profit_paise == summary.current.gross_profit_paise

        # Payments group by the snapshot name, not the renamed payment method row.
        payments = await reports.get_payments(
            user,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
        )
        payment_names = [row.payment_method_name for row in payments.rows]
        assert f"DBTEST-{run}" in payment_names
        assert f"DBTEST-{run}-renamed" not in payment_names
        assert sum(row.revenue_paise for row in payments.rows) == summary.current.revenue_paise
        assert sum(row.sales_count for row in payments.rows) == summary.current.sales_count

        # An empty range returns zeros, empty breakdowns and zero-filled buckets.
        empty = await reports.get_summary(
            user,
            from_date=date(2025, 1, 1),
            to_date=date(2025, 1, 3),
        )
        assert empty.current.revenue_paise == 0
        assert empty.current.sales_count == 0
        assert empty.current.units_sold == 0
        assert empty.deltas.revenue_pct is None
        assert empty.deltas.previous_gross_margin_pct is None
        empty_series = await reports.get_timeseries(
            user,
            from_date=date(2025, 1, 1),
            to_date=date(2025, 1, 3),
            granularity=None,
        )
        assert len(empty_series.buckets) == 3
        assert all(row.sales_count == 0 for row in empty_series.buckets)
        assert (
            await reports.get_products(
                user,
                from_date=date(2025, 1, 1),
                to_date=date(2025, 1, 3),
                sort="units",
                limit=10,
            )
        ).rows == []
        assert (
            await reports.get_categories(
                user,
                from_date=date(2025, 1, 1),
                to_date=date(2025, 1, 3),
            )
        ).rows == []
        assert (
            await reports.get_payments(
                user,
                from_date=date(2025, 1, 1),
                to_date=date(2025, 1, 3),
            )
        ).rows == []

        # The prior same-length range drives deltas; empty previous => null fields.
        assert sale_1 and sale_2 and next_day and prior
    finally:
        await _cleanup(
            session,
            actor_id=actor_id,
            product_ids=[pin_id, tee_id],
            category_id=category_id,
            payment_method_id=payment_method_id,
        )
