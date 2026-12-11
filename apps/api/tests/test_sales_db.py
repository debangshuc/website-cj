"""Opt-in PostgreSQL integration test for the create-sale transaction.

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The tests use real
commits to prove row locking and rollback, so they clean up the rows they create in a
`finally` block. Never point this at the hosted Supabase project.
"""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.sales.repository import SqlSalesRepository
from app.modules.sales.schemas import SaleCreate, SaleLineCreate
from app.modules.sales.service import CreatedSale, SalesService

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


def _service(session: AsyncSession) -> SalesService:
    return SalesService(
        SqlSalesRepository(session),
        SqlInventoryRepository(session),
        session,
    )


def _user(actor_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name="Local Sale Test",
        role="owner",
        is_active=True,
    )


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
            name=f"DBTEST Sale {run} {suffix}",
            sku=f"DBSAL-{run}-{suffix}",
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
            actor_name="Local Sale Test",
        )
    await session.commit()
    return record.id


def _payload(
    *,
    payment_method_id: UUID,
    client_reference: UUID | None = None,
    sold_at: datetime | None = None,
    items: Sequence[tuple[UUID, int]],
    unit_price_paise: int | None = None,
) -> SaleCreate:
    return SaleCreate(
        client_reference=client_reference or uuid4(),
        sold_at=sold_at,
        payment_method_id=payment_method_id,
        customer_name="A. Sharma",
        customer_phone="98765 43210",
        note="Gift wrap",
        items=[
            SaleLineCreate(
                product_id=product_id,
                quantity=quantity,
                unit_price_paise=unit_price_paise,
            )
            for product_id, quantity in items
        ],
    )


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


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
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


async def test_create_sale_round_trip_against_local_postgres(session: AsyncSession) -> None:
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

    try:
        payment_id = await _payment_method_id(session)
        sold_at = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=2)
        payload = _payload(
            payment_method_id=payment_id,
            sold_at=sold_at,
            items=[(pin_id, 2), (tee_id, 1)],
        )

        result = await service.create_sale(user, payload)
        assert result.created is True
        sale = result.sale
        assert sale.sale_code.startswith("RC-")
        assert sale.status == "completed"
        assert sale.payment_method_name == "UPI"
        assert sale.sold_at == sold_at
        assert sale.subtotal_paise == 92_700
        assert sale.total_paise == 92_700
        assert sale.total_cost_paise == 40_000
        assert sale.gross_profit_paise == 52_700
        assert sale.created_by == actor_id
        assert sale.created_by_name == "Local Sale Test"
        assert len(sale.items) == 2
        by_product = {item.product_id: item for item in sale.items}
        assert by_product[pin_id].product_name == f"DBTEST Sale {run} PIN"
        assert by_product[pin_id].sku == f"DBSAL-{run}-PIN"
        assert by_product[pin_id].unit_cost_paise == 18_000
        assert by_product[pin_id].line_total_paise == 79_800
        assert by_product[tee_id].line_profit_paise == 8_900

        stock_rows = (
            await session.execute(
                text(
                    """
                    select id, stock_quantity
                    from public.products
                    where id in :product_ids
                    """
                ).bindparams(bindparam("product_ids", expanding=True)),
                {"product_ids": [pin_id, tee_id]},
            )
        ).all()
        assert dict(stock_rows) == {pin_id: 8, tee_id: 4}

        movement_rows = (
            await session.execute(
                text(
                    """
                    select product_id, movement_type, quantity_delta, balance_after, sale_id
                    from public.inventory_movements
                    where sale_id = :sale_id
                    """
                ),
                {"sale_id": sale.id},
            )
        ).all()
        assert len(movement_rows) == 2
        movements = {row.product_id: row for row in movement_rows}
        assert movements[pin_id].movement_type == "sale"
        assert movements[pin_id].quantity_delta == -2
        assert movements[pin_id].balance_after == 8
        assert movements[pin_id].sale_id == sale.id
        assert movements[tee_id].quantity_delta == -1

        activity = (
            await session.execute(
                text(
                    """
                    select action, entity_type, entity_id, summary, metadata
                    from public.activity_log
                    where entity_id = :sale_id
                    """
                ),
                {"sale_id": sale.id},
            )
        ).one()
        assert activity.action == "sale.created"
        assert activity.entity_type == "sale"
        assert activity.entity_id == sale.id
        assert sale.sale_code in activity.summary
        metadata = activity.metadata
        if isinstance(metadata, str):
            metadata = json.loads(metadata)
        assert metadata["units_count"] == 3

        sold_at_row = await session.execute(
            text("select sold_at from public.sales where id = :sale_id"),
            {"sale_id": sale.id},
        )
        assert sold_at_row.scalar_one() == sold_at

        replay = await service.create_sale(user, payload)
        assert replay.created is False
        assert replay.sale.id == sale.id
        assert replay.sale.sale_code == sale.sale_code
        assert (await _sale_count(session, actor_id)) == 1
        stock_after_replay = (
            await session.execute(
                text("select stock_quantity from public.products where id = :product_id"),
                {"product_id": pin_id},
            )
        ).scalar_one()
        assert stock_after_replay == 8
        movement_count = (
            await session.execute(
                text("select count(*) from public.inventory_movements where sale_id = :sale_id"),
                {"sale_id": sale.id},
            )
        ).scalar_one()
        assert movement_count == 2
        activity_count = (
            await session.execute(
                text("select count(*) from public.activity_log where entity_id = :sale_id"),
                {"sale_id": sale.id},
            )
        ).scalar_one()
        assert activity_count == 1

        changed = payload.model_copy(
            update={"items": [SaleLineCreate(product_id=pin_id, quantity=3)]}
        )
        with pytest.raises(ApiError) as conflict:
            await service.create_sale(user, changed)
        assert conflict.value.code == "IDEMPOTENCY_CONFLICT"
        assert (await _sale_count(session, actor_id)) == 1

        with pytest.raises(ApiError) as oversell:
            await service.create_sale(
                user,
                _payload(payment_method_id=payment_id, items=[(pin_id, 9)]),
            )
        assert oversell.value.code == "INSUFFICIENT_STOCK"
        assert oversell.value.details is not None
        assert oversell.value.details["items"][0]["available"] == 8
        assert (await _sale_count(session, actor_id)) == 1
        assert (
            await session.execute(
                text("select stock_quantity from public.products where id = :product_id"),
                {"product_id": pin_id},
            )
        ).scalar_one() == 8

        with pytest.raises(ApiError) as future:
            await service.create_sale(
                user,
                _payload(
                    payment_method_id=payment_id,
                    sold_at=datetime.now(UTC) + timedelta(minutes=6),
                    items=[(tee_id, 1)],
                ),
            )
        assert future.value.code == "FUTURE_SALE_DATE"
        assert (await _sale_count(session, actor_id)) == 1

        backdated = await service.create_sale(
            user,
            _payload(
                payment_method_id=payment_id,
                sold_at=datetime.now(UTC) - timedelta(days=2),
                items=[(tee_id, 1)],
            ),
        )
        assert backdated.created is True
        assert backdated.sale.sold_at < datetime.now(UTC) - timedelta(days=1)

        assert (await session.execute(RECONCILIATION_SQL)).scalar_one() == 0
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[pin_id, tee_id])


async def test_opposite_cart_order_does_not_deadlock() -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    setup = AsyncSession(bind=engine, expire_on_commit=False)
    product_ids: list[UUID] = []
    try:
        await _insert_actor(setup, actor_id, run)
        product_ids.append(
            await _seed_product(setup, actor_id=actor_id, run=run, suffix="A", stock=5)
        )
        product_ids.append(
            await _seed_product(setup, actor_id=actor_id, run=run, suffix="B", stock=5)
        )
        payment_id = await _payment_method_id(setup)
        await setup.close()

        first, second = product_ids
        session_a = AsyncSession(bind=engine, expire_on_commit=False)
        session_b = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            results = await asyncio.gather(
                _service(session_a).create_sale(
                    _user(actor_id),
                    _payload(
                        payment_method_id=payment_id,
                        items=[(first, 1), (second, 1)],
                    ),
                ),
                _service(session_b).create_sale(
                    _user(actor_id),
                    _payload(
                        payment_method_id=payment_id,
                        items=[(second, 1), (first, 1)],
                    ),
                ),
                return_exceptions=True,
            )
        finally:
            await session_a.close()
            await session_b.close()

        assert all(isinstance(result, CreatedSale) for result in results)

        check = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            stock = (
                await check.execute(
                    text(
                        """
                        select id, stock_quantity
                        from public.products
                        where id in :product_ids
                        """
                    ).bindparams(bindparam("product_ids", expanding=True)),
                    {"product_ids": product_ids},
                )
            ).all()
            assert dict(stock) == {first: 3, second: 3}
            assert (await _sale_count(check, actor_id)) == 2
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        cleaner = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            await _cleanup(cleaner, actor_id=actor_id, product_ids=product_ids)
        finally:
            await cleaner.close()
        await engine.dispose()


async def test_concurrent_last_unit_has_one_winner() -> None:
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
            suffix="LAST",
            stock=1,
        )
        payment_id = await _payment_method_id(setup)
        await setup.close()

        session_a = AsyncSession(bind=engine, expire_on_commit=False)
        session_b = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            results = await asyncio.gather(
                _service(session_a).create_sale(
                    _user(actor_id),
                    _payload(payment_method_id=payment_id, items=[(product_id, 1)]),
                ),
                _service(session_b).create_sale(
                    _user(actor_id),
                    _payload(payment_method_id=payment_id, items=[(product_id, 1)]),
                ),
                return_exceptions=True,
            )
        finally:
            await session_a.close()
            await session_b.close()

        winners = [result for result in results if isinstance(result, CreatedSale)]
        failures = [result for result in results if isinstance(result, ApiError)]
        assert len(winners) == 1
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
            assert stock == 0
            assert (await _sale_count(check, actor_id)) == 1
            movements = (
                await check.execute(
                    text(
                        """
                        select quantity_delta, balance_after
                        from public.inventory_movements
                        where product_id = :product_id and movement_type = 'sale'
                        """
                    ),
                    {"product_id": product_id},
                )
            ).all()
            assert movements == [(-1, 0)]
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        if product_id is not None:
            cleaner = AsyncSession(bind=engine, expire_on_commit=False)
            try:
                await _cleanup(cleaner, actor_id=actor_id, product_ids=[product_id])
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


async def test_concurrent_retry_with_same_reference_replays_once() -> None:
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
            suffix="RETRY",
            stock=5,
        )
        payment_id = await _payment_method_id(setup)
        await setup.close()

        client_reference = uuid4()
        payload = _payload(
            payment_method_id=payment_id,
            client_reference=client_reference,
            items=[(product_id, 1)],
        )
        session_a = AsyncSession(bind=engine, expire_on_commit=False)
        session_b = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            results = await asyncio.gather(
                _service(session_a).create_sale(_user(actor_id), payload),
                _service(session_b).create_sale(_user(actor_id), payload),
                return_exceptions=True,
            )
        finally:
            await session_a.close()
            await session_b.close()

        outcomes = [result for result in results if isinstance(result, CreatedSale)]
        assert len(outcomes) == 2
        assert sorted(result.created for result in outcomes) == [False, True]
        assert outcomes[0].sale.id == outcomes[1].sale.id

        check = AsyncSession(bind=engine, expire_on_commit=False)
        try:
            stock = (
                await check.execute(
                    text("select stock_quantity from public.products where id = :product_id"),
                    {"product_id": product_id},
                )
            ).scalar_one()
            assert stock == 4
            assert (await _sale_count(check, actor_id)) == 1
            assert (
                await check.execute(
                    text(
                        """
                        select count(*)
                        from public.inventory_movements
                        where product_id = :product_id and movement_type = 'sale'
                        """
                    ),
                    {"product_id": product_id},
                )
            ).scalar_one() == 1
            assert (
                await check.execute(
                    text("select count(*) from public.activity_log where actor_id = :actor_id"),
                    {"actor_id": actor_id},
                )
            ).scalar_one() == 1
            assert (await check.execute(RECONCILIATION_SQL)).scalar_one() == 0
        finally:
            await check.close()
    finally:
        if product_id is not None:
            cleaner = AsyncSession(bind=engine, expire_on_commit=False)
            try:
                await _cleanup(cleaner, actor_id=actor_id, product_ids=[product_id])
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


async def _sale_count(session: AsyncSession, actor_id: UUID) -> int:
    result = await session.execute(
        text("select count(*) from public.sales where created_by = :actor_id"),
        {"actor_id": actor_id},
    )
    return int(result.scalar_one())
