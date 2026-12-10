"""Opt-in PostgreSQL integration test for stock-in, adjustments and concurrency.

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). This test uses real
commits to prove row locking, so it cleans up the rows it creates in a `finally` block.
Never point it at the hosted Supabase project.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.inventory.schemas import AdjustmentRequest, StockInRequest
from app.modules.inventory.service import InventoryService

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


def _service(session: AsyncSession) -> InventoryService:
    return InventoryService(SqlInventoryRepository(session), session)


def _user(actor_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name="Local DB Test",
        role="owner",
        is_active=True,
    )


async def _seed_product(
    session: AsyncSession,
    *,
    actor_id: UUID,
    run: str,
    stock: int,
    purchase_price_paise: int = 18_000,
) -> UUID:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    category_id = (
        await session.execute(text("select id from public.categories where name = 'Uncategorized'"))
    ).scalar_one()
    repository = SqlProductRepository(session)
    record = await repository.insert_product(
        ProductInsert(
            name=f"DBTEST Inventory {run}",
            sku=f"DBINV-{run}",
            description=None,
            category_id=category_id,
            purchase_price_paise=purchase_price_paise,
            selling_price_paise=39_900,
            stock_quantity=stock,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert record is not None
    await session.commit()
    return record.id


async def _cleanup(session: AsyncSession, *, product_id: UUID, actor_id: UUID) -> None:
    await session.execute(
        text("delete from public.activity_log where entity_id = :product_id"),
        {"product_id": product_id},
    )
    await session.execute(
        text("delete from public.inventory_movements where product_id = :product_id"),
        {"product_id": product_id},
    )
    await session.execute(
        text("delete from public.products where id = :product_id"),
        {"product_id": product_id},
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


async def test_stock_in_and_adjustment_round_trip(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    product_id = await _seed_product(session, actor_id=actor_id, run=run, stock=10)
    service = _service(session)
    user = _user(actor_id)

    try:
        product, movement = await service.stock_in(
            user,
            product_id,
            StockInRequest(quantity=5, unit_cost_paise=18_500, note="Invoice 2026-114"),
        )
        assert product.stock_quantity == 15
        assert product.purchase_price_paise == 18_500
        assert movement.movement_type == "stock_in"
        assert movement.quantity_delta == 5
        assert movement.balance_after == 15
        assert movement.unit_cost_paise == 18_500
        assert movement.note == "Invoice 2026-114"

        adjusted, adjustment = await service.adjust(
            user,
            product_id,
            AdjustmentRequest(quantity_delta=-2, reason="damage", note="Torn handle"),
        )
        assert adjusted.stock_quantity == 13
        assert adjusted.purchase_price_paise == 18_500
        assert adjustment.movement_type == "adjustment"
        assert adjustment.reason == "damage"
        assert adjustment.balance_after == 13

        items, total = await service.list_movements(product_id, page=1, page_size=10)
        assert total == 2
        assert [row.movement_type for row in items] == ["adjustment", "stock_in"]
        assert [row.balance_after for row in items] == [13, 15]

        mismatches = (await session.execute(RECONCILIATION_SQL)).scalar_one()
        assert mismatches == 0

        actions = (
            await session.execute(
                text(
                    """
                    select action
                    from public.activity_log
                    where entity_id = :product_id
                    order by created_at
                    """
                ),
                {"product_id": product_id},
            )
        ).scalars()
        assert list(actions) == ["product.stock_in", "product.adjusted"]

        with pytest.raises(ApiError) as rejected:
            await service.adjust(
                user,
                product_id,
                AdjustmentRequest(quantity_delta=-99, reason="damage"),
            )
        assert rejected.value.code == "INSUFFICIENT_STOCK"
        current_stock = (
            await session.execute(
                text("select stock_quantity from public.products where id = :product_id"),
                {"product_id": product_id},
            )
        ).scalar_one()
        assert current_stock == 13
    finally:
        await _cleanup(session, product_id=product_id, actor_id=actor_id)


async def test_concurrent_adjustments_are_serialized_and_never_negative() -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    setup = AsyncSession(bind=engine, expire_on_commit=False)
    product_id: UUID | None = None
    try:
        product_id = await _seed_product(setup, actor_id=actor_id, run=run, stock=3)
        await setup.close()

        session_a = AsyncSession(bind=engine, expire_on_commit=False)
        session_b = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            results = await asyncio.gather(
                _service(session_a).adjust(
                    _user(actor_id),
                    product_id,
                    AdjustmentRequest(quantity_delta=-2, reason="damage"),
                ),
                _service(session_b).adjust(
                    _user(actor_id),
                    product_id,
                    AdjustmentRequest(quantity_delta=-2, reason="damage"),
                ),
                return_exceptions=True,
            )
        finally:
            await session_a.close()
            await session_b.close()

        successes = [result for result in results if isinstance(result, tuple)]
        failures = [result for result in results if isinstance(result, ApiError)]
        assert len(successes) == 1
        assert len(failures) == 1
        assert failures[0].code == "INSUFFICIENT_STOCK"

        check = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            stock = (
                await check.execute(
                    text("select stock_quantity from public.products where id = :product_id"),
                    {"product_id": product_id},
                )
            ).scalar_one()
            assert stock == 1
            movements = (
                await check.execute(
                    text(
                        """
                        select quantity_delta, balance_after
                        from public.inventory_movements
                        where product_id = :product_id
                        """
                    ),
                    {"product_id": product_id},
                )
            ).all()
            assert movements == [(-2, 1)]
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        if product_id is not None:
            cleaner = AsyncSession(bind=engine, expire_on_commit=False)
            try:
                await _cleanup(cleaner, product_id=product_id, actor_id=actor_id)
            finally:
                await cleaner.close()
        else:
            cleaner = AsyncSession(bind=engine, expire_on_commit=False)
            try:
                await cleaner.execute(
                    text("delete from auth.users where id = :actor_id"),
                    {"actor_id": actor_id},
                )
                await cleaner.commit()
            finally:
                await cleaner.close()
        await engine.dispose()
