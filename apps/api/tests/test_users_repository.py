"""SQL guards and unit-of-work tests for the admin users repository.

The repository is exercised against a real PostgreSQL 18 cluster in a manual smoke,
not in this suite. These assertions protect decisions that the smoke exposed.
"""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest

from app.core.activity import ActivityEntry
from app.modules.admin.repository import (
    _INSERT_INVITED,
    _MARK_INVITE_RESENT,
    _SELECT_BY_EMAIL,
    _UPDATE_USER,
    SqlUserRepository,
)


def _activity() -> ActivityEntry:
    return ActivityEntry(
        actor_id=None,
        actor_name="Owner",
        action="user.invited",
        entity_type="user",
        entity_id=uuid4(),
        summary="Invited someone",
    )


def _row() -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        email="user@retrochibi.in",
        full_name="User Name",
        role="staff",
        is_active=True,
        invited_at=None,
        activated_at=None,
        last_seen_at=None,
        created_at=datetime.now(UTC),
    )


class FakeResult:
    def __init__(self, row: Any) -> None:
        self._row = row

    def mappings(self) -> FakeResult:
        return self

    def one(self) -> Any:
        return self._row

    def one_or_none(self) -> Any:
        return self._row

    def all(self) -> list[Any]:
        return [] if self._row is None else [self._row]

    def scalar_one(self) -> int:
        return 1


class FakeSession:
    def __init__(self, row: Any = None, *, fail_on_execute: bool = False) -> None:
        self._row = row
        self._fail_on_execute = fail_on_execute
        self.commits = 0
        self.rollbacks = 0

    async def execute(self, statement: Any, parameters: Any = None) -> FakeResult:
        if self._fail_on_execute:
            raise RuntimeError("database failure")
        return FakeResult(self._row)

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


def test_email_lookup_is_case_insensitive() -> None:
    # profiles.email is citext, but the extensions schema is not on the default
    # search_path, so a plain `=` resolves to case-sensitive text equality.
    sql = str(_SELECT_BY_EMAIL)
    assert "lower(email) = lower(cast(:email as text))" in sql


def test_invite_upserts_the_trigger_created_profile() -> None:
    sql = str(_INSERT_INVITED)
    assert "insert into public.profiles" in sql
    assert "on conflict (id) do update" in sql
    assert "cast(:role as public.user_role)" in sql


def test_update_only_changes_supplied_fields() -> None:
    sql = str(_UPDATE_USER)
    assert "coalesce(cast(:role as public.user_role), role)" in sql
    assert "coalesce(cast(:is_active as boolean), is_active)" in sql


def test_resend_refreshes_invited_at() -> None:
    sql = str(_MARK_INVITE_RESENT)
    assert "set invited_at = :invited_at" in sql


async def test_each_mutation_commits_its_unit_of_work() -> None:
    session = FakeSession(_row())
    repository = SqlUserRepository(session)  # type: ignore[arg-type]
    user_id = uuid4()
    now = datetime.now(UTC)

    await repository.create_invited_user(
        user_id=user_id,
        email="user@retrochibi.in",
        full_name="User Name",
        role="staff",
        invited_at=now,
        activity=_activity(),
    )
    assert session.commits == 1

    await repository.apply_update(
        user_id=user_id,
        role="owner",
        is_active=None,
        activities=[_activity()],
    )
    assert session.commits == 2

    await repository.mark_invite_resent(
        user_id=user_id,
        invited_at=now,
        activity=_activity(),
    )
    assert session.commits == 3


async def test_missing_row_rolls_back() -> None:
    session = FakeSession(None)
    repository = SqlUserRepository(session)  # type: ignore[arg-type]

    updated = await repository.apply_update(
        user_id=uuid4(),
        role="owner",
        is_active=None,
        activities=[],
    )

    assert updated is None
    assert session.commits == 0
    assert session.rollbacks == 1


async def test_execute_failure_rolls_back_and_reraises() -> None:
    session = FakeSession(_row(), fail_on_execute=True)
    repository = SqlUserRepository(session)  # type: ignore[arg-type]

    with pytest.raises(RuntimeError):
        await repository.mark_invite_resent(
            user_id=uuid4(),
            invited_at=datetime.now(UTC),
            activity=_activity(),
        )

    assert session.commits == 0
    assert session.rollbacks == 1
