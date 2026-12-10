"""FastAPI dependencies for the admin users endpoints."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser
from app.core.config import Settings
from app.core.db import get_session
from app.core.permissions import require_owner
from app.modules.admin.models import UserRepository
from app.modules.admin.repository import SqlUserRepository
from app.modules.admin.supabase_admin import HttpSupabaseAdmin, SupabaseAdmin
from app.modules.identity.dependencies import CurrentUserDep

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_owner(user: CurrentUserDep) -> CurrentUser:
    """Return the active Owner or raise 403 FORBIDDEN."""
    return require_owner(user)


def get_user_repository(session: SessionDep) -> UserRepository:
    return SqlUserRepository(session)


def get_supabase_admin(request: Request) -> SupabaseAdmin:
    settings = cast(Settings, request.app.state.settings)
    return HttpSupabaseAdmin(
        supabase_url=settings.supabase_url,
        service_role_key=settings.supabase_service_role_key.get_secret_value(),
        invite_redirect_url=settings.invite_redirect_url,
        timeout_seconds=settings.supabase_admin_timeout_seconds,
    )


OwnerDep = Annotated[CurrentUser, Depends(get_owner)]
UserRepositoryDep = Annotated[UserRepository, Depends(get_user_repository)]
SupabaseAdminDep = Annotated[SupabaseAdmin, Depends(get_supabase_admin)]
