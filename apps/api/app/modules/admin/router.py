"""Owner-only user administration endpoints (06-api-contract.md §13)."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.modules.admin.dependencies import (
    OwnerDep,
    SupabaseAdminDep,
    UserRepositoryDep,
)
from app.modules.admin.schemas import (
    InviteUserRequest,
    UpdateUserRequest,
    UserData,
    UserEnvelope,
    UserListEnvelope,
)
from app.modules.admin.service import invite_user, list_users, resend_invite, update_user

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", summary="List users (Owner only)")
async def get_users(_: OwnerDep, repository: UserRepositoryDep) -> UserListEnvelope:
    records = await list_users(repository)
    return UserListEnvelope(data=[UserData.from_record(record) for record in records])


@router.post(
    "/invite",
    status_code=status.HTTP_201_CREATED,
    summary="Invite a user (Owner only)",
)
async def post_invite(
    payload: InviteUserRequest,
    user: OwnerDep,
    repository: UserRepositoryDep,
    admin: SupabaseAdminDep,
) -> UserEnvelope:
    record = await invite_user(
        repository,
        admin,
        user,
        email=str(payload.email),
        full_name=payload.full_name,
        role=payload.role,
    )
    return UserEnvelope(data=UserData.from_record(record))


@router.patch(
    "/{user_id}",
    summary="Change a user role or active state (Owner only)",
)
async def patch_user(
    user_id: UUID,
    payload: UpdateUserRequest,
    user: OwnerDep,
    repository: UserRepositoryDep,
    admin: SupabaseAdminDep,
) -> UserEnvelope:
    record = await update_user(
        repository,
        admin,
        user,
        user_id=user_id,
        role=payload.role,
        is_active=payload.is_active,
    )
    return UserEnvelope(data=UserData.from_record(record))


@router.post(
    "/{user_id}/resend-invite",
    summary="Resend a pending invite (Owner only)",
)
async def post_resend_invite(
    user_id: UUID,
    user: OwnerDep,
    repository: UserRepositoryDep,
    admin: SupabaseAdminDep,
) -> UserEnvelope:
    record = await resend_invite(repository, admin, user, user_id=user_id)
    return UserEnvelope(data=UserData.from_record(record))
