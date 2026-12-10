"""FastAPI dependencies for the catalogue module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.catalog.models import CategoryRepository, ProductRepository
from app.modules.catalog.repository import SqlCategoryRepository, SqlProductRepository
from app.modules.catalog.service import CatalogService, CategoryService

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


def get_category_repository(session: SessionDep) -> CategoryRepository:
    return SqlCategoryRepository(session)


CategoryRepositoryDep = Annotated[CategoryRepository, Depends(get_category_repository)]


def get_category_service(
    repository: CategoryRepositoryDep,
    session: SessionDep,
) -> CategoryService:
    return CategoryService(repository, session)


CategoryServiceDep = Annotated[CategoryService, Depends(get_category_service)]

__all__ = [
    "CatalogRepositoryDep",
    "CatalogServiceDep",
    "CategoryRepositoryDep",
    "CategoryServiceDep",
    "SessionDep",
    "get_catalog_repository",
    "get_catalog_service",
    "get_category_repository",
    "get_category_service",
]
