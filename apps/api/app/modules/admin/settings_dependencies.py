"""FastAPI dependencies for `/meta`, settings and payment methods."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request

from app.core.config import Settings
from app.modules.admin.dependencies import SessionDep
from app.modules.admin.settings_models import SettingsRepository
from app.modules.admin.settings_repository import SqlSettingsRepository
from app.modules.admin.settings_service import SettingsService
from app.modules.catalog.dependencies import StorageAdapterDep


def get_settings_repository(session: SessionDep) -> SettingsRepository:
    return SqlSettingsRepository(session)


SettingsRepositoryDep = Annotated[SettingsRepository, Depends(get_settings_repository)]


def get_settings_service(
    request: Request,
    repository: SettingsRepositoryDep,
    session: SessionDep,
    storage: StorageAdapterDep,
) -> SettingsService:
    settings = cast(Settings, request.app.state.settings)
    return SettingsService(
        repository,
        session,
        storage,
        max_image_bytes=settings.max_image_bytes,
        storage_limit_bytes=settings.storage_limit_bytes,
    )


SettingsServiceDep = Annotated[SettingsService, Depends(get_settings_service)]

__all__ = [
    "SettingsRepositoryDep",
    "SettingsServiceDep",
    "get_settings_repository",
    "get_settings_service",
]
