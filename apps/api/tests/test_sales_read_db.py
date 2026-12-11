"""Opt-in PostgreSQL integration test for sales read/detail (BE-SAL-02).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The test proves the
real IST date boundaries, SQL filters/sorts, aggregates and void visibility. It cleans
up the rows it creates and must never point at the hosted Supabase project.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator, Sequence
from datetime import date, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.auth import CurrentUser
from app.core.dates import ist_day_end_exclusive, ist_day_start
from app.core.errors import ApiError
from app.modules.catalog.models import ProductInsert
from app.modules.catalog.repository import SqlProductRepository
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.sales.models import SaleFilters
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
        full_name="Local Sale Read Test",
        role="owner",
        is_active=True,
    )


def _filters(
    *,
    start: date,
    end: date,
    **overrides: Any,
) -> SaleFilters:
    values: dict[str, Any] = {
        "search": None,
        "payment_method_id": None,
        "status": None,
        "product_id": None,
        "sort": "sold_at_desc",
        "page": 1,
        "page_size": 100,
    }
    values.update(overrides)
    return SaleFilters(
        start_utc=ist_day_start(start),
        end_utc=ist_day_end_exclusive(end),
        **values,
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
            name=f"DBTEST Read {run} {suffix}",
            sku=f"DBREAD-{run}-{suffix}",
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
        actor_name="Local Sale Read Test",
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
    customer_phone: str | None = None,
) -> UUID:
    payload = SaleCreate(
        client_reference=uuid4(),
        sold_at=datetime.fromisoformat(sold_at),
        payment_method_id=payment_method_id,
        customer_name=customer_name,
        customer_phone=customer_phone,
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


async def test_sales_read_filters_summary_and_detail_against_local_postgres(
    session: AsyncSession,
) -> None:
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
        cash = await _payment_method_id(session, "Cash")

        # `late` is just before midnight IST; `midnight` is exactly the boundary.
        late = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-05T23:59:30+05:30",
            items=[(pin_id, 2)],
            customer_name="Late Boundary",
            customer_phone="90000 00001",
        )
        midnight = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-06T00:00:00+05:30",
            items=[(tee_id, 1)],
            customer_name="Early Boundary",
            customer_phone="98765 43210",
        )
        afternoon = await _create_sale(
            session,
            user,
            payment_method_id=cash,
            sold_at="2026-12-06T10:00:00+05:30",
            items=[(pin_id, 1)],
            customer_name="100% Cotton",
        )
        voided = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-06T11:00:00+05:30",
            items=[(tee_id, 3)],
            customer_name="A. Sharma",
        )
        next_day = await _create_sale(
            session,
            user,
            payment_method_id=upi,
            sold_at="2026-12-07T10:00:00+05:30",
            items=[(pin_id, 1), (tee_id, 1)],
            customer_name="Next Day",
        )
        await session.execute(
            text(
                """
                update public.sales
                set status = 'void',
                    voided_at = now(),
                    voided_by = :actor_id,
                    voided_by_name = 'Local Sale Read Test',
                    void_reason = 'Wrong quantity entered'
                where id = :sale_id
                """
            ),
            {"actor_id": actor_id, "sale_id": voided},
        )
        await session.commit()

        repo = SqlSalesRepository(session)

        day = await repo.list_sales(_filters(start=date(2026, 12, 6), end=date(2026, 12, 6)))
        assert [item.id for item in day.items] == [voided, afternoon, midnight]
        assert late not in {item.id for item in day.items}
        assert next_day not in {item.id for item in day.items}
        assert day.total == 3

        # Summary excludes the voided sale even though the row remains visible.
        assert day.summary.sales_count == 2
        assert day.summary.units_count == 2
        assert day.summary.revenue_paise == 12_900 + 39_900
        assert day.summary.gross_profit_paise == 8_900 + 21_900

        # Two adjacent one-day ranges do not overlap and do not lose the boundary row.
        previous = await repo.list_sales(_filters(start=date(2026, 12, 5), end=date(2026, 12, 5)))
        assert [item.id for item in previous.items] == [late]

        by_search = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), search="sharma")
        )
        assert [item.id for item in by_search.items] == [voided]

        by_phone = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), search="98765")
        )
        assert [item.id for item in by_phone.items] == [midnight]

        # `%` is literal: it matches the customer name, not every row.
        by_percent = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), search="100%")
        )
        assert [item.id for item in by_percent.items] == [afternoon]

        by_payment = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), payment_method_id=cash)
        )
        assert [item.id for item in by_payment.items] == [afternoon]

        by_product = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), product_id=tee_id)
        )
        assert {item.id for item in by_product.items} == {midnight, voided, next_day}

        void_only = await repo.list_sales(
            _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), status="void")
        )
        assert [item.id for item in void_only.items] == [voided]
        assert void_only.summary.sales_count == 0
        assert void_only.summary.revenue_paise == 0
        assert void_only.summary.units_count == 0

        for sort, expected in (
            ("total_desc", [next_day, afternoon, voided, midnight]),
            ("profit_desc", [next_day, voided, afternoon, midnight]),
        ):
            sorted_page = await repo.list_sales(
                _filters(start=date(2026, 12, 6), end=date(2026, 12, 7), sort=sort)
            )
            assert [item.id for item in sorted_page.items] == expected, sort

        page = await repo.list_sales(
            _filters(
                start=date(2026, 12, 6),
                end=date(2026, 12, 7),
                sort="sold_at_asc",
                page=2,
                page_size=2,
            )
        )
        assert page.total == 4
        assert [item.id for item in page.items] == [voided, next_day]

        detail = await repo.get_by_id(voided)
        assert detail is not None
        assert detail.status == "void"
        assert detail.void_reason == "Wrong quantity entered"
        assert detail.voided_by_name == "Local Sale Read Test"
        assert len(detail.items) == 1
        assert detail.items[0].product_id == tee_id
        assert detail.items[0].line_cost_paise == 12_000

        assert await repo.get_by_id(uuid4()) is None
        with pytest.raises(ApiError) as missing:
            await _service(session).get_sale(user, uuid4())
        assert missing.value.code == "NOT_FOUND"

        item = next(item for item in day.items if item.id == midnight)
        assert item.items_count == 1
        assert item.units_count == 1
        assert item.payment_method_name == "UPI"
        assert item.created_by_name == "Local Sale Read Test"
        assert item.gross_profit_paise == 8_900
    finally:
        await _cleanup(session, actor_id=actor_id, product_ids=[pin_id, tee_id])
