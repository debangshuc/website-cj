"""Opt-in PostgreSQL integration test for the void-sale transaction (BE-SAL-03).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The tests use real
commits to prove row locking, single-restore, archived blocking and rollback, then clean
up the rows they create. Never point this at the hosted Supabase project.
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import pytest
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.activity import ActivityEntry, ActivityWriter
from app.core.auth import CurrentUser
from app.core.dates import ist_day_end_exclusive, ist_day_start
from app.core.errors import ApiError
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.sales.models import SaleFilters
from app.modules.sales.repository import SqlSalesRepository
from app.modules.sales.schemas import SaleCreate, SaleLineCreate, SaleVoid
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

RECONCILIATION_SQL = text(
    """
    with latest as (
      select distinct on (product_id)
        product_id,
        balance_after
      from public.inventory_movements
      order by product_id, created_at desc, id desc
    )
    select count(*)
    from public.products p
    left join latest l on l.product_id = p.id
    where p.stock_quantity <> coalesce(l.balance_after, 0)
    """
)


def _service(
    session: AsyncSession,
    *,
    activity: ActivityWriter | None = None,
) -> SalesService:
    return SalesService(
        SqlSalesRepository(session),
        SqlInventoryRepository(session),
        session,
        activity=activity,
    )


def _user(actor_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name="Local Void Test",
        role="owner",
        is_active=True,
    )


def _filters(*, start: date, end: date) -> SaleFilters:
    return SaleFilters(
        search=None,
        start_utc=ist_day_start(start),
        end_utc=ist_day_end_exclusive(end),
        payment_method_id=None,
        status=None,
        product_id=None,
        sort="sold_at_desc",
        page=1,
        page_size=100,
    )


class _ExplodingActivity:
    """Activity writer that always fails, to prove the void transaction rolls back."""

    async def record(self, entry: ActivityEntry) -> None:
        raise RuntimeError("simulated activity write failure")


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    await session.commit()


async def _payment_method_id(session: AsyncSession, name: str = "UPI") -> UUID:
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
    purchase_price_paise: int = 18_000,
    selling_price_paise: int = 39_900,
) -> UUID:
    category_id = (
        await session.execute(text("select id from public.categories where name = 'Uncategorized'"))
    ).scalar_one()
    repository = SqlProductRepository(session)
    record = await repository.insert_product(
        ProductInsert(
            name=f"DBTEST Void {run} {suffix}",
            sku=f"DBVOID-{run}-{suffix}",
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
    if stock > 0:
        await repository.insert_opening_stock_movement(
            product_id=record.id,
            quantity=stock,
            balance_after=stock,
            unit_cost_paise=purchase_price_paise,
            note="Opening count",
            actor_id=actor_id,
            actor_name="Local Void Test",
        )
    await session.commit()
    return record.id


async def _create_sale(
    session: AsyncSession,
    user: CurrentUser,
    *,
    payment_method_id: UUID,
    items: Sequence[tuple[UUID, int]],
    sold_at: datetime | None = None,
) -> UUID:
    payload = SaleCreate(
        client_reference=uuid4(),
        sold_at=sold_at,
        payment_method_id=payment_method_id,
        customer_name="A. Sharma",
        customer_phone="98765 43210",
        note=None,
        items=[
            SaleLineCreate(product_id=product_id, quantity=quantity)
            for product_id, quantity in items
        ],
    )
    result = await _service(session).create_sale(user, payload)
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


async def _stock(session: AsyncSession, product_id: UUID) -> int:
    result = await session.execute(
        text("select stock_quantity from public.products where id = :product_id"),
        {"product_id": product_id},
    )
    return int(result.scalar_one())


async def _void_movements(session: AsyncSession, sale_id: UUID) -> list[tuple[UUID, int, int]]:
    result = await session.execute(
        text(
            """
            select product_id, quantity_delta, balance_after
            from public.inventory_movements
            where sale_id = :sale_id and movement_type = 'void'
            order by product_id
            """
        ),
        {"sale_id": sale_id},
    )
    return [(row.product_id, row.quantity_delta, row.balance_after) for row in result.all()]


async def _activity(session: AsyncSession, sale_id: UUID) -> list[tuple[str, str]]:
    result = await session.execute(
        text(
            """
            select action, summary
            from public.activity_log
            where entity_id = :sale_id
            order by created_at, action
            """
        ),
        {"sale_id": sale_id},
    )
    return [(str(row.action), str(row.summary)) for row in result.all()]


async def _activity_count(
    session: AsyncSession,
    *,
    actor_id: UUID,
    action: str,
) -> int:
    result = await session.execute(
        text(
            """
            select count(*)
            from public.activity_log
            where actor_id = :actor_id and action = :action
            """
        ),
        {"actor_id": actor_id, "action": action},
    )
    return int(result.scalar_one())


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


async def test_void_round_trip_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    pin_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="PIN",
        stock=10,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    tee_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="TEE",
        stock=5,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    service = _service(session)
    user = _user(actor_id)
    sold_at = datetime(2026, 12, 5, 10, 15, tzinfo=UTC)

    try:
        payment_id = await _payment_method_id(session)
        sale_id = await _create_sale(
            session,
            user,
            payment_method_id=payment_id,
            items=[(pin_id, 2), (tee_id, 1)],
            sold_at=sold_at,
        )
        assert await _stock(session, pin_id) == 8
        assert await _stock(session, tee_id) == 4

        voided = await service.void_sale(
            user,
            sale_id,
            SaleVoid(reason="  Wrong quantity entered  "),
        )

        assert voided.status == "void"
        assert voided.voided_at is not None
        assert voided.voided_by == actor_id
        assert voided.voided_by_name == "Local Void Test"
        assert voided.void_reason == "Wrong quantity entered"
        # Stored totals survive the void for audit.
        assert voided.total_paise == 92_700
        assert voided.total_cost_paise == 40_000
        assert voided.gross_profit_paise == 52_700
        assert {item.product_id for item in voided.items} == {pin_id, tee_id}

        assert await _stock(session, pin_id) == 10
        assert await _stock(session, tee_id) == 5
        movements = await _void_movements(session, sale_id)
        assert {row[0]: (row[1], row[2]) for row in movements} == {
            pin_id: (2, 10),
            tee_id: (1, 5),
        }

        activity = await _activity(session, sale_id)
        assert [action for action, _ in activity] == ["sale.created", "sale.voided"]
        assert "Voided sale" in activity[-1][1]
        metadata = (
            await session.execute(
                text(
                    """
                    select metadata
                    from public.activity_log
                    where entity_id = :sale_id and action = 'sale.voided'
                    """
                ),
                {"sale_id": sale_id},
            )
        ).scalar_one()
        if isinstance(metadata, str):
            metadata = json.loads(metadata)
        assert metadata["units_count"] == 3
        assert metadata["reason"] == "Wrong quantity entered"
        assert metadata["sale_code"].startswith("RC-")

        # The voided sale stays visible with its status, while the range summary
        # excludes it from revenue, profit, units and count.
        repository = SqlSalesRepository(session)
        listing = await repository.list_sales(
            _filters(start=date(2026, 12, 5), end=date(2026, 12, 5))
        )
        assert [item.id for item in listing.items] == [sale_id]
        assert listing.items[0].status == "void"
        assert listing.summary.sales_count == 0
        assert listing.summary.units_count == 0
        assert listing.summary.revenue_paise == 0
        assert listing.summary.gross_profit_paise == 0

        detail = await repository.get_by_id(sale_id)
        assert detail is not None
        assert detail.status == "void"
        assert detail.void_reason == "Wrong quantity entered"
        assert detail.items

        # A repeat is rejected after the sale lock and never restores stock twice.
        with pytest.raises(ApiError) as repeat:
            await service.void_sale(user, sale_id, SaleVoid(reason="Wrong quantity again"))
        assert repeat.value.code == "SALE_ALREADY_VOID"
        assert await _stock(session, pin_id) == 10
        assert await _stock(session, tee_id) == 5
        assert len(await _void_movements(session, sale_id)) == 2
        assert await _activity_count(session, actor_id=actor_id, action="sale.voided") == 1

        assert (await session.execute(RECONCILIATION_SQL)).scalar_one() == 0
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[pin_id, tee_id])


async def test_void_archived_product_is_blocked_without_stock_change(
    session: AsyncSession,
) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    product_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="ARCH",
        stock=4,
    )
    user = _user(actor_id)

    try:
        payment_id = await _payment_method_id(session)
        sale_id = await _create_sale(
            session,
            user,
            payment_method_id=payment_id,
            items=[(product_id, 4)],
        )
        assert await _stock(session, product_id) == 0

        # Archiving is allowed because the sale emptied the product.
        await session.execute(
            text("update public.products set is_active = false where id = :product_id"),
            {"product_id": product_id},
        )
        await session.commit()

        with pytest.raises(ApiError) as blocked:
            await _service(session).void_sale(
                user,
                sale_id,
                SaleVoid(reason="Wrong quantity entered"),
            )
        assert blocked.value.code == "PRODUCT_ARCHIVED"
        assert blocked.value.details is not None
        assert blocked.value.details["items"][0]["product_id"] == str(product_id)

        assert await _stock(session, product_id) == 0
        assert await _void_movements(session, sale_id) == []
        status = (
            await session.execute(
                text("select status from public.sales where id = :sale_id"),
                {"sale_id": sale_id},
            )
        ).scalar_one()
        assert status == "completed"
        assert await _activity_count(session, actor_id=actor_id, action="sale.voided") == 0
        assert (await session.execute(RECONCILIATION_SQL)).scalar_one() == 0
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[product_id])


async def test_void_rolls_back_when_the_activity_write_fails() -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    setup = AsyncSession(bind=engine, expire_on_commit=False)
    product_id: UUID | None = None
    try:
        await _insert_actor(setup, actor_id, run)
        product_id = await _seed_product(
            setup,
            actor_id=actor_id,
            run=run,
            suffix="ROLL",
            stock=6,
        )
        payment_id = await _payment_method_id(setup)
        user = _user(actor_id)
        sale_id = await _create_sale(
            setup,
            user,
            payment_method_id=payment_id,
            items=[(product_id, 2)],
        )
        assert await _stock(setup, product_id) == 4
        await setup.close()

        failing = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            with pytest.raises(RuntimeError):
                await _service(failing, activity=_ExplodingActivity()).void_sale(
                    user,
                    sale_id,
                    SaleVoid(reason="Wrong quantity entered"),
                )
        finally:
            await failing.close()

        check = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            assert await _stock(check, product_id) == 4
            assert await _void_movements(check, sale_id) == []
            status = (
                await check.execute(
                    text("select status from public.sales where id = :sale_id"),
                    {"sale_id": sale_id},
                )
            ).scalar_one()
            assert status == "completed"
            assert await _activity_count(check, actor_id=actor_id, action="sale.voided") == 0
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        cleaner = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            await _cleanup(
                cleaner,
                actor_id=actor_id,
                product_ids=[product_id] if product_id is not None else [],
            )
        finally:
            await cleaner.close()
        await engine.dispose()


async def test_concurrent_voids_restore_stock_once() -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    setup = AsyncSession(bind=engine, expire_on_commit=False)
    product_id: UUID | None = None
    try:
        await _insert_actor(setup, actor_id, run)
        product_id = await _seed_product(
            setup,
            actor_id=actor_id,
            run=run,
            suffix="RACE",
            stock=5,
        )
        payment_id = await _payment_method_id(setup)
        user = _user(actor_id)
        sale_id = await _create_sale(
            setup,
            user,
            payment_method_id=payment_id,
            items=[(product_id, 2)],
        )
        assert await _stock(setup, product_id) == 3
        await setup.close()

        session_a = AsyncSession(bind=engine, expire_on_commit=False)
        session_b = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            results = await asyncio.gather(
                _service(session_a).void_sale(
                    user,
                    sale_id,
                    SaleVoid(reason="Wrong quantity entered"),
                ),
                _service(session_b).void_sale(
                    user,
                    sale_id,
                    SaleVoid(reason="Wrong quantity entered"),
                ),
                return_exceptions=True,
            )
        finally:
            await session_a.close()
            await session_b.close()

        winners = [result for result in results if not isinstance(result, BaseException)]
        failures = [result for result in results if isinstance(result, ApiError)]
        assert len(winners) == 1
        assert len(failures) == 1
        assert failures[0].code == "SALE_ALREADY_VOID"

        check = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            assert await _stock(check, product_id) == 5
            assert await _void_movements(check, sale_id) == [(product_id, 2, 5)]
            assert await _activity_count(check, actor_id=actor_id, action="sale.voided") == 1
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        cleaner = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            await _cleanup(
                cleaner,
                actor_id=actor_id,
                product_ids=[product_id] if product_id is not None else [],
            )
        finally:
            await cleaner.close()
        await engine.dispose()


async def test_void_uses_ist_range_summary_exclusion(session: AsyncSession) -> None:
    """A voided sale near an IST midnight stays visible but out of that day's summary."""
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    product_id = await _seed_product(
        session,
        actor_id=actor_id,
        run=run,
        suffix="IST",
        stock=4,
    )
    user = _user(actor_id)
    try:
        payment_id = await _payment_method_id(session)
        # 2026-12-05 00:10 IST is 2026-12-04 18:40 UTC.
        sale_id = await _create_sale(
            session,
            user,
            payment_method_id=payment_id,
            items=[(product_id, 1)],
            sold_at=datetime(2026, 12, 4, 18, 40, tzinfo=UTC),
        )
        await _service(session).void_sale(
            user,
            sale_id,
            SaleVoid(reason="Wrong quantity entered"),
        )

        repository = SqlSalesRepository(session)
        matching = await repository.list_sales(
            _filters(start=date(2026, 12, 5), end=date(2026, 12, 5))
        )
        assert [item.id for item in matching.items] == [sale_id]
        assert matching.summary.sales_count == 0
        assert matching.summary.revenue_paise == 0

        previous_day = await repository.list_sales(
            _filters(start=date(2026, 12, 4), end=date(2026, 12, 4))
        )
        assert previous_day.items == []
        assert (await session.execute(RECONCILIATION_SQL)).scalar_one() == 0
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[product_id])
