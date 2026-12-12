"""Opt-in PostgreSQL integration test for the activity feed (BE-INS-03).

Skipped unless all destructive-test guards are present (13-testing-strategy §6):

    APP_ENV=test
    TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1:55432/retro_chibi
    ALLOW_DESTRUCTIVE_TESTS=true

Migrations must already be applied (`scripts/dev-db.ps1 reset`). The test proves the
real SQL date boundaries, actor/action/entity filters, newest-first pagination,
empty pages, role denial and JSONB metadata projection against the disposable local
PostgreSQL 18 cluster. It never points at the hosted Supabase project.
"""

from __future__ import annotations

import json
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
from app.core.dates import IST
from app.core.errors import ApiError
from app.modules.insights.activity_repository import SqlActivityRepository
from app.modules.insights.activity_service import ActivityService

DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
ALLOW_DESTRUCTIVE = os.environ.get("ALLOW_DESTRUCTIVE_TESTS") == "true"

pytestmark = pytest.mark.skipif(
    not DATABASE_URL or not ALLOW_DESTRUCTIVE,
    reason=(
        "Set TEST_DATABASE_URL and ALLOW_DESTRUCTIVE_TESTS=true after applying migrations "
        "to the disposable local PostgreSQL 18 cluster."
    ),
)


def _user(actor_id: UUID, *, role: str = "owner", name: str) -> CurrentUser:
    return CurrentUser(
        id=actor_id,
        email=f"dbtest-{str(actor_id)[:8]}@example.invalid",
        full_name=name,
        role=role,  # type: ignore[arg-type]
        is_active=True,
    )


async def _insert_actor(session: AsyncSession, actor_id: UUID, run: str, name: str) -> None:
    await session.execute(
        text("insert into auth.users (id, email) values (:id, :email)"),
        {"id": actor_id, "email": f"dbtest-{run}-{str(actor_id)[:6]}@example.invalid"},
    )
    await session.execute(
        text("update public.profiles set full_name = :name where id = :id"),
        {"name": name, "id": actor_id},
    )
    await session.commit()


async def _insert_activity(
    session: AsyncSession,
    *,
    actor_id: UUID,
    actor_name: str,
    action: str,
    entity_type: str,
    entity_id: UUID | None,
    summary: str,
    created_at: datetime,
    metadata: dict[str, Any] | None = None,
) -> UUID:
    result = await session.execute(
        text(
            """
            insert into public.activity_log (
              actor_id, actor_name, action, entity_type, entity_id, summary,
              metadata, created_at
            )
            values (
              :actor_id, :actor_name, :action, :entity_type, :entity_id, :summary,
              cast(:metadata as jsonb), :created_at
            )
            returning id
            """
        ),
        {
            "actor_id": actor_id,
            "actor_name": actor_name,
            "action": action,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "summary": summary,
            "metadata": json.dumps(metadata or {}),
            "created_at": created_at,
        },
    )
    entry_id = UUID(str(result.scalar_one()))
    await session.commit()
    return entry_id


async def _cleanup(
    session: AsyncSession,
    *,
    actor_ids: Sequence[UUID],
) -> None:
    await session.execute(
        text("delete from public.activity_log where actor_id in :actor_ids").bindparams(
            bindparam("actor_ids", expanding=True)
        ),
        {"actor_ids": list(actor_ids)},
    )
    await session.execute(
        text("delete from auth.users where id in :actor_ids").bindparams(
            bindparam("actor_ids", expanding=True)
        ),
        {"actor_ids": list(actor_ids)},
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


async def test_activity_feed_against_local_postgres(session: AsyncSession) -> None:
    run = uuid4().hex[:8]
    owner_id = uuid4()
    staff_id = uuid4()
    owner_name = f"DBTEST Owner {run}"
    staff_name = f"DBTEST Staff {run}"
    await _insert_actor(session, owner_id, run, owner_name)
    await _insert_actor(session, staff_id, run, staff_name)

    entity_id = uuid4()
    sensitive_metadata = {
        "sku": f"DBACT-{run}",
        "quantity": 5,
        "reason": "Cycle count",
        "password": "not-a-real-password",
        "access_token": "not-a-real-token",
        "authorization": "Bearer not-a-real-bearer",
        "request_body": {"items": [{"product_id": str(entity_id)}]},
        "customer_phone": "+910000000000",
        "note": "secret=not-a-real-secret",
    }

    try:
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="product.created",
            entity_type="product",
            entity_id=entity_id,
            summary="Created product DBACT",
            created_at=datetime(2026, 12, 10, 10, 0, tzinfo=IST),
        )
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="sale.created",
            entity_type="sale",
            entity_id=entity_id,
            summary="Recorded sale DBACT-1",
            created_at=datetime(2026, 12, 10, 11, 0, tzinfo=IST),
        )
        await _insert_activity(
            session,
            actor_id=staff_id,
            actor_name=staff_name,
            action="sale.created",
            entity_type="sale",
            entity_id=entity_id,
            summary="Recorded sale DBACT-2",
            created_at=datetime(2026, 12, 10, 12, 30, tzinfo=IST),
        )
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="product.updated",
            entity_type="product",
            entity_id=entity_id,
            summary="Updated product DBACT",
            created_at=datetime(2026, 12, 10, 12, 0, tzinfo=IST),
        )
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="product.stock_in",
            entity_type="product",
            entity_id=entity_id,
            summary="Stocked in 5 of DBACT",
            created_at=datetime(2026, 12, 10, 13, 0, tzinfo=IST),
            metadata=sensitive_metadata,
        )
        # Half-open IST boundaries: still 9 Dec at 23:55, exactly 11 Dec at 00:00.
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="settings.updated",
            entity_type="settings",
            entity_id=None,
            summary="Updated business settings",
            created_at=datetime(2026, 12, 9, 23, 55, tzinfo=IST),
        )
        await _insert_activity(
            session,
            actor_id=owner_id,
            actor_name=owner_name,
            action="export.downloaded",
            entity_type="export",
            entity_id=None,
            summary="Exported sales CSV",
            created_at=datetime(2026, 12, 11, 0, 0, tzinfo=IST),
        )

        service = ActivityService(SqlActivityRepository(session))
        owner = _user(owner_id, name=owner_name)

        first_page = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action=None,
            entity_type=None,
            page=1,
            page_size=2,
        )
        assert first_page.total == 5
        assert first_page.page == 1
        assert first_page.page_size == 2
        assert [entry.summary for entry in first_page.entries] == [
            "Stocked in 5 of DBACT",
            "Recorded sale DBACT-2",
        ]
        assert all(entry.created_at.tzinfo is not None for entry in first_page.entries)

        # Metadata projection is applied by the service after the JSONB read.
        sanitized = first_page.entries[0].metadata
        assert sanitized == {
            "sku": f"DBACT-{run}",
            "quantity": 5,
            "reason": "Cycle count",
            "note": "[redacted]",
        }

        last_page = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action=None,
            entity_type=None,
            page=3,
            page_size=2,
        )
        assert [entry.summary for entry in last_page.entries] == ["Created product DBACT"]
        assert last_page.total == 5

        beyond = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action=None,
            entity_type=None,
            page=4,
            page_size=2,
        )
        assert beyond.entries == []
        assert beyond.total == 5

        by_owner = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=str(owner_id),
            action=None,
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert by_owner.total == 4
        assert {entry.actor_name for entry in by_owner.entries} == {owner_name}

        by_name = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=f"owner {run}",
            action=None,
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert by_name.total == 4

        group = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action="product",
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert [entry.action for entry in group.entries] == [
            "product.stock_in",
            "product.updated",
            "product.created",
        ]

        exact = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action="sale.created",
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert exact.total == 2
        assert {entry.actor_name for entry in exact.entries} == {owner_name, staff_name}

        sales = await service.list_activity(
            owner,
            from_date=date(2026, 12, 10),
            to_date=date(2026, 12, 10),
            actor=None,
            action=None,
            entity_type="sale",
            page=1,
            page_size=25,
        )
        assert sales.total == 2
        assert {entry.entity_type for entry in sales.entries} == {"sale"}

        ninth = await service.list_activity(
            owner,
            from_date=date(2026, 12, 9),
            to_date=date(2026, 12, 9),
            actor=None,
            action=None,
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert [entry.summary for entry in ninth.entries] == ["Updated business settings"]

        eleventh = await service.list_activity(
            owner,
            from_date=date(2026, 12, 11),
            to_date=date(2026, 12, 11),
            actor=None,
            action=None,
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert [entry.summary for entry in eleventh.entries] == ["Exported sales CSV"]

        empty = await service.list_activity(
            owner,
            from_date=date(2025, 1, 1),
            to_date=date(2025, 1, 3),
            actor=None,
            action=None,
            entity_type=None,
            page=1,
            page_size=25,
        )
        assert empty.entries == []
        assert empty.total == 0

        with pytest.raises(ApiError) as denied:
            await service.list_activity(
                _user(staff_id, role="staff", name=staff_name),
                from_date=date(2026, 12, 10),
                to_date=date(2026, 12, 10),
                actor=None,
                action=None,
                entity_type=None,
                page=1,
                page_size=25,
            )
        assert denied.value.code == "FORBIDDEN"
        assert denied.value.status_code == 403
    finally:
        await _cleanup(session, actor_ids=[owner_id, staff_id])
