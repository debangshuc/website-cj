"""FastAPI dependencies for the catalogue module."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import get_session
from app.core.storage import HttpSupabaseStorage, StorageAdapter
from app.modules.catalog.image_service import ProductImageService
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


def get_storage_adapter(request: Request) -> StorageAdapter:
    settings = cast(Settings, request.app.state.settings)
    return HttpSupabaseStorage(
        supabase_url=settings.supabase_url,
        service_role_key=settings.supabase_service_role_key.get_secret_value(),
        bucket=settings.storage_bucket,
        timeout_seconds=settings.supabase_storage_timeout_seconds,
    )


StorageAdapterDep = Annotated[StorageAdapter, Depends(get_storage_adapter)]


def get_product_image_service(
    request: Request,
    repository: CatalogRepositoryDep,
    session: SessionDep,
    storage: StorageAdapterDep,
) -> ProductImageService:
    settings = cast(Settings, request.app.state.settings)
    return ProductImageService(
        repository,
        session,
        storage,
        max_image_bytes=settings.max_image_bytes,
        storage_limit_bytes=settings.storage_limit_bytes,
    )


ProductImageServiceDep = Annotated[ProductImageService, Depends(get_product_image_service)]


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
    "ProductImageServiceDep",
    "SessionDep",
    "StorageAdapterDep",
    "get_catalog_repository",
    "get_catalog_service",
    "get_category_repository",
    "get_category_service",
    "get_product_image_service",
    "get_storage_adapter",
]
