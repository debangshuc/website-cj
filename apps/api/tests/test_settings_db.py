"""Opt-in PostgreSQL integration test for the settings repository.

Skipped unless the destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

It runs inside one transaction and rolls back, so it never leaves rows behind.
Migrations must already be applied (`scripts/dev-db.ps1 reset`). Never point this at
the hosted Supabase project.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.modules.admin.settings_models import (
    PaymentMethodUpdateValues,
    SettingsUpdateValues,
)
from app.modules.admin.settings_repository import SqlSettingsRepository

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


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-settings-{run}@example.invalid"},
    )


async def test_settings_round_trip_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    actor_id = uuid4()
    await _insert_actor(session, actor_id, run)
    repository = SqlSettingsRepository(session)

    original = await repository.get_business_settings()
    assert original is not None
    assert original.currency == "INR"
    assert original.timezone == "Asia/Kolkata"

    name = f"DBTEST {run} Studio"
    updated = await repository.update_settings(
        SettingsUpdateValues(
            business_name=name,
            address="  42 Test Lane  ",
            phone="+91 98765 43210",
            email=f"db-{run}@example.invalid",
            default_low_stock_threshold=9,
            receipt_footer="DBTEST footer",
            alerts_enabled=False,
            actor_id=actor_id,
        )
    )
    assert updated is not None
    assert updated.business_name == name
    assert updated.address == "  42 Test Lane  "
    assert updated.email == f"db-{run}@example.invalid"
    assert updated.default_low_stock_threshold == 9
    assert updated.receipt_footer == "DBTEST footer"
    assert updated.alerts_enabled is False
    assert updated.updated_at > original.updated_at

    logo_path = f"branding/{uuid4().hex}.webp"
    with_logo = await repository.set_logo_path(logo_path, actor_id=actor_id)
    assert with_logo is not None and with_logo.logo_path == logo_path
    cleared = await repository.set_logo_path(None, actor_id=actor_id)
    assert cleared is not None and cleared.logo_path is None

    categories = await repository.list_active_categories()
    assert any(category.name == "Uncategorized" for category in categories)

    method_name = f"DBTEST-{run}"
    created = await repository.insert_payment_method(name=method_name, sort_order=999)
    assert created is not None
    assert created.name == method_name
    assert await repository.payment_method_name_exists(method_name)
    assert await repository.payment_method_name_exists(method_name.lower())
    assert not await repository.payment_method_name_exists(method_name, exclude_id=created.id)

    duplicate = await repository.insert_payment_method(name=method_name.upper(), sort_order=1)
    assert duplicate is None

    renamed = await repository.update_payment_method(
        created.id,
        PaymentMethodUpdateValues(name=f"{method_name}-RENAMED", sort_order=1000),
    )
    assert renamed is not None
    assert renamed.name == f"{method_name}-RENAMED"
    assert renamed.sort_order == 1000

    active = await repository.list_payment_methods(include_inactive=False)
    assert created.id in {method.id for method in active}
    others = [method for method in active if method.id != created.id]
    for method in others:
        assert (
            await repository.set_payment_method_active(
                method.id,
                is_active=False,
                expected_active=True,
            )
            is not None
        )

    # The method under test is now the only active one and cannot be deactivated.
    assert (
        await repository.set_payment_method_active(
            created.id,
            is_active=False,
            expected_active=True,
        )
        is None
    )
    still_active = await repository.get_payment_method(created.id)
    assert still_active is not None and still_active.is_active is True

    reactivated = await repository.set_payment_method_active(
        others[0].id,
        is_active=True,
        expected_active=False,
    )
    assert reactivated is not None and reactivated.is_active is True

    inactive = await repository.list_payment_methods(include_inactive=True)
    assert len(inactive) >= len(active)
