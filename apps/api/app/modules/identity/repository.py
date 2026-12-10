"""SQLAlchemy repository for `public.profiles`."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import ProfileRecord

_SELECT_PROFILE = text(
    """
    select id, email::text as email, full_name, role::text as role, is_active
    from public.profiles
    where id = :user_id
    """
)

_UPDATE_FULL_NAME = text(
    """
    update public.profiles
       set full_name = :full_name
     where id = :user_id
    returning id, email::text as email, full_name, role::text as role, is_active
    """
)


def _to_record(row: Any) -> ProfileRecord:
    return ProfileRecord(
        id=row.id,
        email=str(row.email),
        full_name=str(row.full_name),
        role=str(row.role),
        is_active=bool(row.is_active),
    )


class SqlProfileRepository:
    """Read and update the caller's own profile.

    `update_full_name` owns its single-row unit of work; profile changes never span
    another module, so the repository commits before returning.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: UUID) -> ProfileRecord | None:
        result = await self._session.execute(_SELECT_PROFILE, {"user_id": user_id})
        row = result.mappings().one_or_none()
        return _to_record(row) if row is not None else None

    async def update_full_name(self, user_id: UUID, full_name: str) -> ProfileRecord | None:
        result = await self._session.execute(
            _UPDATE_FULL_NAME,
            {"user_id": user_id, "full_name": full_name},
        )
        row = result.mappings().one_or_none()
        if row is None:
            return None
        record = _to_record(row)
        await self._session.commit()
        return record
