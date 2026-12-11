"""Opt-in PostgreSQL integration test for the product repository.

This is skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

It runs inside one transaction and rolls back, so it never leaves rows behind. Migrations
must already be applied (scripts/dev-db.ps1 reset or scripts/ci-db.sh apply). Never point
this at the hosted Supabase project.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.modules.catalog.models import (
    ProductFilters,
    ProductInsert,
    ProductUpdateValues,
)
from app.modules.catalog.repository import SqlProductRepository

DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
ALLOW_DESTRUCTIVE = os.environ.get("ALLOW_DESTRUCTIVE_TESTS") == "true"

pytestmark = pytest.mark.skipif(
    not DATABASE_URL or not ALLOW_DESTRUCTIVE,
    reason=(
        "Set TEST_DATABASE_URL and ALLOW_DESTRUCTIVE_TESTS=true after applying migrations "
        "to the disposable local PostgreSQL 18 cluster."
    ),
)


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    assert os.environ.get("APP_ENV") == "test"
    engine = create_async_engine(DATABASE_URL, poolclass=NullPool)
    async with engine.connect() as connection:
        transaction = await connection.begin()
        db_session = AsyncSession(bind=connection, expire_on_commit=False)
        try:
            yield db_session
        finally:
            await db_session.close()
            await transaction.rollback()
    await engine.dispose()


async def test_repository_round_trip_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email) on conflict (id) do nothing"),
        {"id": actor_id, "email": f"dbtest-{run}@example.invalid"},
    )
    category_id = (
        await session.execute(text("select id from public.categories where name = 'Uncategorized'"))
    ).scalar_one()

    repository = SqlProductRepository(session)
    suggestion = await repository.next_sku()
    assert suggestion.startswith("SKU-") and len(suggestion) == 10

    records = []
    for index in range(3):
        sku = f"DBTEST-{run}-{index}"
        stock = 7 if index == 0 else index
        record = await repository.insert_product(
            ProductInsert(
                name=f"DBTEST {run} Product {index}",
                sku=sku,
                description="Repository smoke",
                category_id=category_id,
                purchase_price_paise=1_000,
                selling_price_paise=2_000,
                stock_quantity=stock,
                low_stock_threshold=10,
                actor_id=actor_id,
            )
        )
        assert record is not None
        assert record.sku == sku
        records.append(record)

    zero_record = await repository.insert_product(
        ProductInsert(
            name=f"DBTEST {run} Archive",
            sku=f"DBTEST-{run}-archive",
            description=None,
            category_id=category_id,
            purchase_price_paise=1_000,
            selling_price_paise=2_000,
            stock_quantity=0,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert zero_record is not None

    opening = records[0]
    await repository.insert_opening_stock_movement(
        product_id=opening.id,
        quantity=opening.stock_quantity,
        balance_after=opening.stock_quantity,
        unit_cost_paise=opening.purchase_price_paise,
        note="Opening count",
        actor_id=actor_id,
        actor_name="Local DB Test",
    )

    low_filter = ProductFilters(
        search=f"DBTEST {run}",
        category_id=category_id,
        stock="low",
        include_archived=False,
        archived_only=False,
        sort="stock_asc",
        page=1,
        page_size=10,
    )
    low_result = await repository.list_products(low_filter)
    assert low_result.total == 3
    assert [row.stock_quantity for row in low_result.items] == [1, 2, 7]
    assert low_result.summary.total_products >= 3

    wildcard_filter = ProductFilters(
        search="%",
        category_id=None,
        stock=None,
        include_archived=False,
        archived_only=False,
        sort="name_asc",
        page=1,
        page_size=10,
    )
    wildcard_result = await repository.list_products(wildcard_filter)
    assert wildcard_result.total == 0  # no DB test names contain a literal percent sign

    duplicate = await repository.insert_product(
        ProductInsert(
            name="DBTEST duplicate",
            sku=f"dbtest-{run}-0",
            description=None,
            category_id=category_id,
            purchase_price_paise=1_000,
            selling_price_paise=2_000,
            stock_quantity=0,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert duplicate is None

    updated = await repository.update_product(
        opening.id,
        ProductUpdateValues(
            name=f"DBTEST {run} Renamed",
            sku=opening.sku,
            description="Updated",
            category_id=category_id,
            purchase_price_paise=1_500,
            selling_price_paise=2_500,
            low_stock_threshold=4,
            expected_updated_at=opening.updated_at,
            actor_id=actor_id,
        ),
    )
    assert updated is not None
    assert updated.name.endswith("Renamed")
    assert updated.purchase_price_paise == 1_500

    locked = await repository.lock_by_ids([opening.id])
    assert [row.id for row in locked] == [opening.id]

    image_path = f"products/{opening.id}/{uuid4().hex}.webp"
    with_image = await repository.set_image_path(
        opening.id,
        image_path,
        actor_id=actor_id,
    )
    assert with_image is not None and with_image.image_path == image_path
    cleared = await repository.set_image_path(opening.id, None, actor_id=actor_id)
    assert cleared is not None and cleared.image_path is None

    archived = await repository.set_active(
        zero_record.id,
        is_active=False,
        actor_id=actor_id,
        expected_active=True,
        require_zero_stock=True,
    )
    assert archived is not None and archived.is_active is False

    hidden = await repository.list_products(low_filter)
    assert hidden.total == 2  # the renamed product's threshold changed to 4, so stock 7 is "in"
    archived_filter = ProductFilters(
        search=f"DBTEST {run}",
        category_id=None,
        stock="archived",
        include_archived=True,
        archived_only=True,
        sort="updated_desc",
        page=1,
        page_size=10,
    )
    assert (await repository.list_products(archived_filter)).total == 1

    reconciliation = await session.execute(
        text(
            """
            select count(*)
            from public.products p
            left join lateral (
              select balance_after
              from public.inventory_movements
              where product_id = p.id
              order by created_at desc, id desc
              limit 1
            ) m on true
            where p.id = :product_id
              and p.stock_quantity <> coalesce(m.balance_after, 0)
            """
        ),
        {"product_id": opening.id},
    )
    assert reconciliation.scalar_one() == 0
