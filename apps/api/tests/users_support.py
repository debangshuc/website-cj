"""Test doubles for the admin users endpoints.

Profiles and Supabase Auth are in-memory: no database, network, admin key or hosted
project is required.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

from tests.auth_support import FakeProfileRepository, owner_profile, staff_profile

from app.core.activity import ActivityEntry
from app.modules.admin.models import UserRecord
from app.modules.admin.supabase_admin import SupabaseAdminError
from app.modules.identity.models import ProfileRecord

SECOND_OWNER_ID = UUID("44444444-4444-4444-8444-444444444444")
INVITED_ID = UUID("55555555-5555-4555-8555-555555555555")
INACTIVE_ID = UUID("66666666-6666-4666-8666-666666666666")
NEW_INVITE_ID = UUID("77777777-7777-4777-8777-777777777777")

CREATED_AT = datetime(2026, 1, 1, 9, 0, tzinfo=UTC)


def user_record(
    profile: ProfileRecord,
    *,
    activated: bool = True,
    created_at: datetime = CREATED_AT,
    last_seen_at: datetime | None = None,
) -> UserRecord:
    return UserRecord(
        id=profile.id,
        email=profile.email,
        full_name=profile.full_name,
        role=profile.role,
        is_active=profile.is_active,
        invited_at=created_at,
        activated_at=created_at if activated else None,
        last_seen_at=last_seen_at,
        created_at=created_at,
    )


def default_user_records() -> list[UserRecord]:
    return [
        user_record(owner_profile()),
        user_record(staff_profile()),
        user_record(
            ProfileRecord(
                id=INVITED_ID,
                email="invited@retrochibi.in",
                full_name="Invited Person",
                role="staff",
                is_active=True,
            ),
            activated=False,
        ),
        user_record(
            ProfileRecord(
                id=INACTIVE_ID,
                email="inactive@retrochibi.in",
                full_name="Inactive Person",
                role="staff",
                is_active=False,
            ),
        ),
    ]


def second_owner_record() -> UserRecord:
    return user_record(
        ProfileRecord(
            id=SECOND_OWNER_ID,
            email="co-owner@retrochibi.in",
            full_name="Co Owner",
            role="owner",
            is_active=True,
        ),
    )


class FakeUserRepository:
    """In-memory `UserRepository` that keeps auth lookups in sync."""

    def __init__(
        self,
        records: Sequence[UserRecord],
        *,
        profiles: FakeProfileRepository | None = None,
    ) -> None:
        self.records: dict[UUID, UserRecord] = {record.id: record for record in records}
        self.profiles = profiles
        self.activities: list[ActivityEntry] = []
        self.apply_error: Exception | None = None

    async def list_users(self) -> list[UserRecord]:
        return sorted(self.records.values(), key=lambda record: (record.created_at, record.id))

    async def get_by_id(self, user_id: UUID) -> UserRecord | None:
        return self.records.get(user_id)

    async def get_by_email(self, email: str) -> UserRecord | None:
        normalized = email.lower()
        for record in self.records.values():
            if record.email.lower() == normalized:
                return record
        return None

    async def count_active_owners(self, *, exclude_id: UUID) -> int:
        return sum(
            1
            for record in self.records.values()
            if record.role == "owner" and record.is_active and record.id != exclude_id
        )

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
        record = UserRecord(
            id=user_id,
            email=email,
            full_name=full_name,
            role=role,
            is_active=True,
            invited_at=invited_at,
            activated_at=None,
            last_seen_at=None,
            created_at=invited_at,
        )
        self.records[user_id] = record
        self.activities.append(activity)
        return record

    async def apply_update(
        self,
        *,
        user_id: UUID,
        role: str | None,
        is_active: bool | None,
        activities: Sequence[ActivityEntry],
    ) -> UserRecord | None:
        current = self.records.get(user_id)
        if current is None:
            return None
        if self.apply_error is not None:
            raise self.apply_error
        updated = replace(
            current,
            role=role if role is not None else current.role,
            is_active=is_active if is_active is not None else current.is_active,
        )
        self.records[user_id] = updated
        self.activities.extend(activities)
        self._sync_profile(updated)
        return updated

    async def mark_invite_resent(
        self,
        *,
        user_id: UUID,
        invited_at: datetime,
        activity: ActivityEntry,
    ) -> UserRecord | None:
        current = self.records.get(user_id)
        if current is None:
            return None
        updated = replace(current, invited_at=invited_at)
        self.records[user_id] = updated
        self.activities.append(activity)
        return updated

    def _sync_profile(self, record: UserRecord) -> None:
        if self.profiles is None or record.id not in self.profiles.profiles:
            return
        self.profiles.profiles[record.id] = replace(
            self.profiles.profiles[record.id],
            full_name=record.full_name,
            role=record.role,
            is_active=record.is_active,
        )


class FakeSupabaseAdmin:
    """Configurable fake for invite/resend/ban calls."""

    def __init__(self) -> None:
        self.invite_calls: list[dict[str, str]] = []
        self.resend_calls: list[str] = []
        self.ban_calls: list[tuple[UUID, bool]] = []
        self.invite_error: SupabaseAdminError | None = None
        self.resend_error: SupabaseAdminError | None = None
        self.ban_error: SupabaseAdminError | None = None
        self.next_user_id = NEW_INVITE_ID

    async def invite_user(self, *, email: str, full_name: str, role: str) -> UUID:
        if self.invite_error is not None:
            raise self.invite_error
        self.invite_calls.append({"email": email, "full_name": full_name, "role": role})
        return self.next_user_id

    async def resend_invite(self, *, email: str) -> None:
        if self.resend_error is not None:
            raise self.resend_error
        self.resend_calls.append(email)

    async def set_banned(self, *, user_id: UUID, banned: bool) -> None:
        if self.ban_error is not None:
            raise self.ban_error
        self.ban_calls.append((user_id, banned))
