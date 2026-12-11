"""FastAPI dependencies for the sales module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.inventory.models import InventoryRepository
from app.modules.sales.models import SalesRepository
from app.modules.sales.repository import SqlSalesRepository
from app.modules.sales.service import SalesService

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_sales_repository(session: SessionDep) -> SalesRepository:
    return SqlSalesRepository(session)


SalesRepositoryDep = Annotated[SalesRepository, Depends(get_sales_repository)]
InventoryRepositoryDep = Annotated[InventoryRepository, Depends(get_inventory_repository)]


def get_sales_service(
    repository: SalesRepositoryDep,
    inventory: InventoryRepositoryDep,
    session: SessionDep,
) -> SalesService:
    return SalesService(repository, inventory, session)


SalesServiceDep = Annotated[SalesService, Depends(get_sales_service)]

__all__ = [
    "InventoryRepositoryDep",
    "SalesRepositoryDep",
    "SalesServiceDep",
    "SessionDep",
    "get_sales_repository",
    "get_sales_service",
]
