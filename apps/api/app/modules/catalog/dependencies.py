"""FastAPI dependencies for the catalogue module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.catalog.models import ProductRepository
from app.modules.catalog.repository import SqlProductRepository
from app.modules.catalog.service import CatalogService

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_catalog_repository(session: SessionDep) -> ProductRepository:
    return SqlProductRepository(session)


CatalogRepositoryDep = Annotated[ProductRepository, Depends(get_catalog_repository)]


def get_catalog_service(
    repository: CatalogRepositoryDep,
    session: SessionDep,
) -> CatalogService:
    return CatalogService(repository, session)


CatalogServiceDep = Annotated[CatalogService, Depends(get_catalog_service)]

__all__ = [
    "CatalogRepositoryDep",
    "CatalogServiceDep",
    "SessionDep",
    "get_catalog_repository",
    "get_catalog_service",
]
