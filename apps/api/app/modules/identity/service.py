"""Identity services: resolve an authenticated profile, update the caller's name."""

from __future__ import annotations

from uuid import UUID

from app.core.auth import CurrentUser, TokenClaims
from app.core.errors import ApiError
from app.core.permissions import Role, is_role
from app.modules.identity.models import ProfileRecord, ProfileRepository


def _role_of(record: ProfileRecord) -> Role:
    if not is_role(record.role):  # pragma: no cover - impossible with the DB enum
        raise ApiError("INTERNAL_ERROR", "The profile has an unsupported role.")
    return record.role


def _to_current_user(record: ProfileRecord) -> CurrentUser:
    return CurrentUser(
        id=record.id,
        email=record.email,
        full_name=record.full_name,
        role=_role_of(record),
        is_active=record.is_active,
    )


async def resolve_user(claims: TokenClaims, repository: ProfileRepository) -> CurrentUser:
    """Map the verified `sub` to an active profile. Role always comes from the DB."""
    try:
        user_id = UUID(claims.subject)
    except ValueError as exc:
        raise ApiError("TOKEN_INVALID", "The access token is invalid.") from exc

    record = await repository.get_by_id(user_id)
    if record is None:
        raise ApiError("PROFILE_MISSING", "No profile exists for this account.")
    if not record.is_active:
        raise ApiError("ACCOUNT_INACTIVE", "This account is inactive.")
    return _to_current_user(record)


async def update_profile(
    repository: ProfileRepository,
    user: CurrentUser,
    *,
    full_name: str,
) -> CurrentUser:
    """Update the caller's own `full_name`; every other field is read-only."""
    record = await repository.update_full_name(user.id, full_name)
    if record is None:
        raise ApiError("PROFILE_MISSING", "No profile exists for this account.")
    if not record.is_active:
        raise ApiError("ACCOUNT_INACTIVE", "This account is inactive.")
    return _to_current_user(record)
