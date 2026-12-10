"""User administration domain records and repository interface."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

from app.core.activity import ActivityEntry

UserStatus = Literal["invited", "active", "inactive"]


@dataclass(frozen=True, slots=True)
class UserRecord:
    id: UUID
    email: str
    full_name: str
    role: str
    is_active: bool
    invited_at: datetime | None
    activated_at: datetime | None
    last_seen_at: datetime | None
    created_at: datetime

    @property
    def status(self) -> UserStatus:
        """Derived status (05-data-model.md §4.1); never stored."""
        if not self.is_active:
            return "inactive"
        if self.activated_at is None:
            return "invited"
        return "active"


class UserRepository(Protocol):
    """Profile reads and writes for the admin module.

    Mutations take the activity entries that belong to the same unit of work so a
    profile change and its audit rows commit (or roll back) together.
    """

    async def list_users(self) -> list[UserRecord]: ...

    async def get_by_id(self, user_id: UUID) -> UserRecord | None: ...

    async def get_by_email(self, email: str) -> UserRecord | None: ...

    async def count_active_owners(self, *, exclude_id: UUID) -> int: ...

    async def create_invited_user(
        self,
        *,
        user_id: UUID,
        email: str,
        full_name: str,
        role: str,
        invited_at: datetime,
        activity: ActivityEntry,
    ) -> UserRecord: ...

    async def apply_update(
        self,
        *,
        user_id: UUID,
        role: str | None,
        is_active: bool | None,
        activities: Sequence[ActivityEntry],
    ) -> UserRecord | None: ...

    async def mark_invite_resent(
        self,
        *,
        user_id: UUID,
        invited_at: datetime,
        activity: ActivityEntry,
    ) -> UserRecord | None: ...
