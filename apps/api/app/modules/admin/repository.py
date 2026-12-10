"""SQLAlchemy repository for user administration (`public.profiles`).

Each mutation owns its unit of work. A preceding read (for example the duplicate
email lookup) has already opened an implicit session transaction, so the mutation
commits explicitly instead of relying on `session.begin()`.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, SqlActivityWriter
from app.modules.admin.models import UserRecord

_COLUMNS = """
    id,
    email::text as email,
    full_name,
    role::text as role,
    is_active,
    invited_at,
    activated_at,
    last_seen_at,
    created_at
"""

_SELECT_BY_ID = text(
    f"""
    select {_COLUMNS}
    from public.profiles
    where id = :user_id
    """
)

_SELECT_BY_EMAIL = text(
    f"""
    select {_COLUMNS}
    from public.profiles
    where lower(email) = lower(cast(:email as text))
    """
)

_LIST_USERS = text(
    f"""
    select {_COLUMNS}
    from public.profiles
    order by created_at asc, id asc
    """
)

_COUNT_ACTIVE_OWNERS = text(
    """
    select count(*) as owner_count
    from public.profiles
    where role = 'owner'
      and is_active
      and id <> :exclude_id
    """
)

_INSERT_INVITED = text(
    f"""
    insert into public.profiles (id, email, full_name, role, invited_at)
    values (:user_id, :email, :full_name, cast(:role as public.user_role), :invited_at)
    on conflict (id) do update
       set email = excluded.email,
           full_name = excluded.full_name,
           role = excluded.role,
           invited_at = excluded.invited_at
    returning {_COLUMNS}
    """
)

_UPDATE_USER = text(
    f"""
    update public.profiles
       set role = coalesce(cast(:role as public.user_role), role),
           is_active = coalesce(cast(:is_active as boolean), is_active)
     where id = :user_id
    returning {_COLUMNS}
    """
)

_MARK_INVITE_RESENT = text(
    f"""
    update public.profiles
       set invited_at = :invited_at
     where id = :user_id
    returning {_COLUMNS}
    """
)


def _to_record(row: Any) -> UserRecord:
    return UserRecord(
        id=row.id,
        email=str(row.email),
        full_name=str(row.full_name),
        role=str(row.role),
        is_active=bool(row.is_active),
        invited_at=row.invited_at,
        activated_at=row.activated_at,
        last_seen_at=row.last_seen_at,
        created_at=row.created_at,
    )


class SqlUserRepository:
    """Profile repository whose mutations commit with their audit entries."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._activity = SqlActivityWriter(session)

    async def list_users(self) -> list[UserRecord]:
        result = await self._session.execute(_LIST_USERS)
        return [_to_record(row) for row in result.mappings().all()]

    async def get_by_id(self, user_id: UUID) -> UserRecord | None:
        result = await self._session.execute(_SELECT_BY_ID, {"user_id": user_id})
        row = result.mappings().one_or_none()
        return _to_record(row) if row is not None else None

    async def get_by_email(self, email: str) -> UserRecord | None:
        result = await self._session.execute(_SELECT_BY_EMAIL, {"email": email})
        row = result.mappings().one_or_none()
        return _to_record(row) if row is not None else None

    async def count_active_owners(self, *, exclude_id: UUID) -> int:
        result = await self._session.execute(
            _COUNT_ACTIVE_OWNERS,
            {"exclude_id": exclude_id},
        )
        return int(result.scalar_one())

    async def create_invited_user(
        self,
        *,
        user_id: UUID,
        email: str,
        full_name: str,
        role: str,
        invited_at: datetime,
        activity: ActivityEntry,
    ) -> UserRecord:
        try:
            result = await self._session.execute(
                _INSERT_INVITED,
                {
                    "user_id": user_id,
                    "email": email,
                    "full_name": full_name,
                    "role": role,
                    "invited_at": invited_at,
                },
            )
            row = result.mappings().one()
            await self._activity.record(activity)
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        return _to_record(row)

    async def apply_update(
        self,
        *,
        user_id: UUID,
        role: str | None,
        is_active: bool | None,
        activities: Sequence[ActivityEntry],
    ) -> UserRecord | None:
        try:
            result = await self._session.execute(
                _UPDATE_USER,
                {"user_id": user_id, "role": role, "is_active": is_active},
            )
            row = result.mappings().one_or_none()
            if row is None:
                await self._session.rollback()
                return None
            for activity in activities:
                await self._activity.record(activity)
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        return _to_record(row)

    async def mark_invite_resent(
        self,
        *,
        user_id: UUID,
        invited_at: datetime,
        activity: ActivityEntry,
    ) -> UserRecord | None:
        try:
            result = await self._session.execute(
                _MARK_INVITE_RESENT,
                {"user_id": user_id, "invited_at": invited_at},
            )
            row = result.mappings().one_or_none()
            if row is None:
                await self._session.rollback()
                return None
            await self._activity.record(activity)
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise
        return _to_record(row)
