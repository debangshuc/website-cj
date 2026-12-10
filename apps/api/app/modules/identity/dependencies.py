"""FastAPI dependencies for authentication and profile resolution."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import (
    CurrentUser,
    TokenClaims,
    get_jwks_cache,
    verify_access_token,
)
from app.core.config import Settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.modules.identity.models import ProfileRepository
from app.modules.identity.repository import SqlProfileRepository
from app.modules.identity.service import resolve_user

_bearer = HTTPBearer(auto_error=False, description="Supabase access token")

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


async def get_bearer_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> str:
    if credentials is None or not credentials.credentials:
        raise ApiError("UNAUTHENTICATED", "Authentication is required.")
    if credentials.scheme.lower() != "bearer":
        raise ApiError("TOKEN_INVALID", "The access token is invalid.")
    return credentials.credentials


async def get_token_claims(
    request: Request,
    token: Annotated[str, Depends(get_bearer_token)],
) -> TokenClaims:
    settings = _settings(request)
    return await verify_access_token(
        token,
        cache=get_jwks_cache(request),
        issuer=settings.resolved_jwt_issuer,
        audience=settings.supabase_jwt_audience,
        leeway_seconds=settings.auth_clock_skew_seconds,
    )


def get_profile_repository(session: SessionDep) -> ProfileRepository:
    return SqlProfileRepository(session)


async def get_current_user(
    request: Request,
    claims: Annotated[TokenClaims, Depends(get_token_claims)],
    repository: Annotated[ProfileRepository, Depends(get_profile_repository)],
) -> CurrentUser:
    user = await resolve_user(claims, repository)
    # The request log includes the resolved user when authentication succeeds.
    request.state.user_id = str(user.id)
    return user


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
ProfileRepositoryDep = Annotated[ProfileRepository, Depends(get_profile_repository)]
