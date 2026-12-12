"""FastAPI dependencies for the insights module."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.modules.insights.models import DashboardRepository
from app.modules.insights.repository import SqlDashboardRepository
from app.modules.insights.service import DashboardService

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_dashboard_repository(session: SessionDep) -> DashboardRepository:
    return SqlDashboardRepository(session)


DashboardRepositoryDep = Annotated[DashboardRepository, Depends(get_dashboard_repository)]


def get_dashboard_service(repository: DashboardRepositoryDep) -> DashboardService:
    return DashboardService(repository)


DashboardServiceDep = Annotated[DashboardService, Depends(get_dashboard_service)]

__all__ = [
    "DashboardRepositoryDep",
    "DashboardServiceDep",
    "SessionDep",
    "get_dashboard_repository",
    "get_dashboard_service",
]
