"""FastAPI dependencies for the inventory module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.inventory.models import InventoryRepository
from app.modules.inventory.repository import SqlInventoryRepository
from app.modules.inventory.service import InventoryService

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_inventory_repository(session: SessionDep) -> InventoryRepository:
    return SqlInventoryRepository(session)


InventoryRepositoryDep = Annotated[InventoryRepository, Depends(get_inventory_repository)]


def get_inventory_service(
    repository: InventoryRepositoryDep,
    session: SessionDep,
) -> InventoryService:
    return InventoryService(repository, session)


InventoryServiceDep = Annotated[InventoryService, Depends(get_inventory_service)]

__all__ = [
    "InventoryRepositoryDep",
    "InventoryServiceDep",
    "SessionDep",
    "get_inventory_repository",
    "get_inventory_service",
]
