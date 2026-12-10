"""`GET /me` and `PATCH /me` (06-api-contract.md §6)."""

from __future__ import annotations

from fastapi import APIRouter

from app.core.auth import CurrentUser
from app.modules.identity.dependencies import CurrentUserDep, ProfileRepositoryDep
from app.modules.identity.schemas import MeData, MeEnvelope, MeUpdate
from app.modules.identity.service import update_profile

router = APIRouter(tags=["identity"])


def _me_data(user: CurrentUser) -> MeData:
    return MeData(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        is_active=user.is_active,
        permissions=user.permissions,
    )


@router.get("/me", summary="Current profile and permissions")
async def get_me(user: CurrentUserDep) -> MeEnvelope:
    return MeEnvelope(data=_me_data(user))


@router.patch("/me", summary="Update the caller's full name only")
async def patch_me(
    payload: MeUpdate,
    user: CurrentUserDep,
    repository: ProfileRepositoryDep,
) -> MeEnvelope:
    updated = await update_profile(repository, user, full_name=payload.full_name)
    return MeEnvelope(data=_me_data(updated))
