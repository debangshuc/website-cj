"""User administration rules (03-personas-and-permissions.md §6 and §9)."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError

from app.core.activity import ActivityEntry
from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.modules.admin.models import UserRecord, UserRepository
from app.modules.admin.supabase_admin import (
    SupabaseAdmin,
    SupabaseAdminError,
    SupabaseAdminNotConfiguredError,
)

_EMAIL_EXISTS_MESSAGE = "An account with this email already exists."
_LAST_OWNER_MESSAGE = "At least one active Owner must remain."
_SELF_ROLE_MESSAGE = "Owners cannot change their own role."
_SELF_DEACTIVATE_MESSAGE = "Owners cannot deactivate their own account."
_ADMIN_UNAVAILABLE_MESSAGE = "Supabase Auth could not complete the request."
_ADMIN_NOT_CONFIGURED_MESSAGE = "User administration is not configured."


def _entry(
    actor: CurrentUser,
    target_id: UUID,
    action: str,
    summary: str,
    metadata: Mapping[str, Any],
) -> ActivityEntry:
    return ActivityEntry(
        actor_id=actor.id,
        actor_name=actor.full_name,
        action=action,
        entity_type="user",
        entity_id=target_id,
        summary=summary,
        metadata=metadata,
    )


async def list_users(repository: UserRepository) -> list[UserRecord]:
    return await repository.list_users()


async def invite_user(
    repository: UserRepository,
    admin: SupabaseAdmin,
    actor: CurrentUser,
    *,
    email: str,
    full_name: str,
    role: str,
) -> UserRecord:
    """Invite through Supabase Auth, then persist the pending profile."""
    normalized_email = email.strip().lower()
    if await repository.get_by_email(normalized_email) is not None:
        raise ApiError("USER_EXISTS", _EMAIL_EXISTS_MESSAGE)

    try:
        user_id = await admin.invite_user(
            email=normalized_email,
            full_name=full_name,
            role=role,
        )
    except SupabaseAdminNotConfiguredError as exc:
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_NOT_CONFIGURED_MESSAGE) from exc
    except SupabaseAdminError as exc:
        if exc.status_code in {409, 422}:
            raise ApiError("USER_EXISTS", _EMAIL_EXISTS_MESSAGE) from exc
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_UNAVAILABLE_MESSAGE) from exc

    invited_at = datetime.now(UTC)
    activity = _entry(
        actor,
        user_id,
        "user.invited",
        f"Invited {normalized_email} as {role}",
        {"email": normalized_email, "role": role},
    )
    try:
        return await repository.create_invited_user(
            user_id=user_id,
            email=normalized_email,
            full_name=full_name,
            role=role,
            invited_at=invited_at,
            activity=activity,
        )
    except IntegrityError as exc:
        raise ApiError("USER_EXISTS", _EMAIL_EXISTS_MESSAGE) from exc


async def update_user(
    repository: UserRepository,
    admin: SupabaseAdmin,
    actor: CurrentUser,
    *,
    user_id: UUID,
    role: str | None,
    is_active: bool | None,
) -> UserRecord:
    """Change a role and/or active state with self and last-owner guards."""
    target = await repository.get_by_id(user_id)
    if target is None:
        raise ApiError("NOT_FOUND", "User not found.")

    role_change = role is not None and role != target.role
    deactivation = is_active is False and target.is_active
    reactivation = is_active is True and not target.is_active

    removes_active_owner = (
        target.role == "owner"
        and target.is_active
        and ((role is not None and role != "owner") or is_active is False)
    )

    if target.id == actor.id:
        if role_change:
            raise ApiError("CANNOT_CHANGE_OWN_ROLE", _SELF_ROLE_MESSAGE)
        if deactivation:
            remaining_owners = await repository.count_active_owners(exclude_id=target.id)
            if remaining_owners == 0:
                raise ApiError("LAST_OWNER", _LAST_OWNER_MESSAGE)
            raise ApiError("CANNOT_CHANGE_OWN_ROLE", _SELF_DEACTIVATE_MESSAGE)
    elif removes_active_owner:
        remaining_owners = await repository.count_active_owners(exclude_id=target.id)
        if remaining_owners == 0:
            raise ApiError("LAST_OWNER", _LAST_OWNER_MESSAGE)

    activities: list[ActivityEntry] = []
    if role_change:
        assert role is not None  # narrows for mypy; implied by role_change
        activities.append(
            _entry(
                actor,
                target.id,
                "user.role_changed",
                f"Changed {target.full_name} role from {target.role} to {role}",
                {"email": target.email, "old_role": target.role, "new_role": role},
            )
        )
    if deactivation:
        activities.append(
            _entry(
                actor,
                target.id,
                "user.deactivated",
                f"Deactivated {target.email}",
                {"email": target.email},
            )
        )
    if reactivation:
        activities.append(
            _entry(
                actor,
                target.id,
                "user.reactivated",
                f"Reactivated {target.email}",
                {"email": target.email},
            )
        )

    try:
        updated = await repository.apply_update(
            user_id=target.id,
            role=role if role_change else None,
            is_active=is_active if (deactivation or reactivation) else None,
            activities=activities,
        )
    except IntegrityError as exc:
        if "active owner" in str(exc.orig).lower():
            raise ApiError("LAST_OWNER", _LAST_OWNER_MESSAGE) from exc
        raise
    if updated is None:
        raise ApiError("NOT_FOUND", "User not found.")

    if deactivation:
        await _set_banned(admin, target.id, banned=True)
    if reactivation:
        await _set_banned(admin, target.id, banned=False)
    return updated


async def resend_invite(
    repository: UserRepository,
    admin: SupabaseAdmin,
    actor: CurrentUser,
    *,
    user_id: UUID,
) -> UserRecord:
    """Resend the Supabase invite for a profile that is still pending."""
    target = await repository.get_by_id(user_id)
    if target is None:
        raise ApiError("NOT_FOUND", "User not found.")
    if not target.is_active or target.activated_at is not None:
        raise ApiError("INVITE_NOT_PENDING", "Only a pending invitation can be resent.")

    try:
        await admin.resend_invite(email=target.email)
    except SupabaseAdminNotConfiguredError as exc:
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_NOT_CONFIGURED_MESSAGE) from exc
    except SupabaseAdminError as exc:
        if exc.status_code == 404:
            raise ApiError(
                "NOT_FOUND",
                "This account no longer exists in Supabase Auth.",
            ) from exc
        if exc.status_code in {409, 422}:
            raise ApiError(
                "INVITE_NOT_PENDING", "Only a pending invitation can be resent."
            ) from exc
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_UNAVAILABLE_MESSAGE) from exc

    resent_at = datetime.now(UTC)
    activity = _entry(
        actor,
        target.id,
        "user.invite_resent",
        f"Resent invite to {target.email}",
        {"email": target.email},
    )
    updated = await repository.mark_invite_resent(
        user_id=target.id,
        invited_at=resent_at,
        activity=activity,
    )
    if updated is None:
        raise ApiError("NOT_FOUND", "User not found.")
    return updated


async def _set_banned(admin: SupabaseAdmin, user_id: UUID, *, banned: bool) -> None:
    try:
        await admin.set_banned(user_id=user_id, banned=banned)
    except SupabaseAdminNotConfiguredError as exc:
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_NOT_CONFIGURED_MESSAGE) from exc
    except SupabaseAdminError as exc:
        raise ApiError("SERVICE_UNAVAILABLE", _ADMIN_UNAVAILABLE_MESSAGE) from exc
