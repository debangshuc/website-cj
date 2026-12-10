"""Opt-in PostgreSQL integration test for the category repository.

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
    CategoryInsert,
    CategoryUpdateValues,
    ProductInsert,
)
from app.modules.catalog.repository import SqlCategoryRepository, SqlProductRepository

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


async def test_category_round_trip_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    name = f"DBTEST {run}"
    renamed = f"DBTEST {run} Renamed"
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email) on conflict (id) do nothing"),
        {"id": actor_id, "email": f"dbtest-{run}@example.invalid"},
    )

    repository = SqlCategoryRepository(session)
    product_repository = SqlProductRepository(session)

    created = await repository.insert_category(
        CategoryInsert(
            name=name,
            description="Repository smoke",
            actor_id=actor_id,
        )
    )
    assert created is not None
    assert created.name == name
    assert created.is_active is True
    assert created.product_count == 0

    duplicate = await repository.insert_category(
        CategoryInsert(name=name.lower(), description=None, actor_id=actor_id)
    )
    assert duplicate is None

    assert await repository.name_exists(name.upper()) is True
    assert await repository.name_exists(name, exclude_id=created.id) is False

    listed = await repository.list_categories(include_inactive=False)
    assert created.id in [row.id for row in listed]

    product = await product_repository.insert_product(
        ProductInsert(
            name=f"DBTEST {run} Product",
            sku=f"DBTEST-{run}-CAT",
            description=None,
            category_id=created.id,
            purchase_price_paise=1_000,
            selling_price_paise=2_000,
            stock_quantity=0,
            low_stock_threshold=5,
            actor_id=actor_id,
        )
    )
    assert product is not None

    in_use = await repository.set_active(
        created.id,
        is_active=False,
        actor_id=actor_id,
        expected_active=True,
        require_no_active_products=True,
    )
    assert in_use is None
    still_active = await repository.get_by_id(created.id)
    assert still_active is not None and still_active.is_active is True
    assert still_active.product_count == 1

    updated = await repository.update_category(
        created.id,
        CategoryUpdateValues(name=renamed, description=None, actor_id=actor_id),
    )
    assert updated is not None
    assert updated.name == renamed
    assert updated.description is None

    duplicate_update = await repository.update_category(
        created.id,
        CategoryUpdateValues(name="Apparel", description=None, actor_id=actor_id),
    )
    assert duplicate_update is None

    archived = await product_repository.set_active(
        product.id,
        is_active=False,
        actor_id=actor_id,
        expected_active=True,
        require_zero_stock=True,
    )
    assert archived is not None

    deactivated = await repository.set_active(
        created.id,
        is_active=False,
        actor_id=actor_id,
        expected_active=True,
        require_no_active_products=True,
    )
    assert deactivated is not None
    assert deactivated.is_active is False and deactivated.product_count == 0

    active_only = await repository.list_categories(include_inactive=False)
    assert created.id not in [row.id for row in active_only]
    with_inactive = await repository.list_categories(include_inactive=True)
    assert created.id in [row.id for row in with_inactive]

    retained_product = await product_repository.get_by_id(product.id)
    assert retained_product is not None
    assert retained_product.category_id == created.id
    assert retained_product.category_name == renamed

    repeat = await repository.set_active(
        created.id,
        is_active=False,
        actor_id=actor_id,
        expected_active=True,
    )
    assert repeat is None

    reactivated = await repository.set_active(
        created.id,
        is_active=True,
        actor_id=actor_id,
        expected_active=False,
    )
    assert reactivated is not None and reactivated.is_active is True
