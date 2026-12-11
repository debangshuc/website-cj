"""FastAPI dependencies for the CSV export module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.catalog.dependencies import CatalogRepositoryDep
from app.modules.exports.service import ExportService
from app.modules.sales.dependencies import SalesRepositoryDep

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_export_service(
    products: CatalogRepositoryDep,
    sales: SalesRepositoryDep,
    session: SessionDep,
) -> ExportService:
    return ExportService(products, sales, session)


ExportServiceDep = Annotated[ExportService, Depends(get_export_service)]

__all__ = [
    "ExportServiceDep",
    "SessionDep",
    "get_export_service",
]
