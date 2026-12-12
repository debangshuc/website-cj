"""Dashboard endpoint (06-api-contract.md §7).

Both roles can load the dashboard. The Owner payload carries financial metrics and
comparison deltas; the Staff payload has counts and units only. Money never reaches
the Staff schema.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, cast

from fastapi import APIRouter, Query, Request

from app.core.config import Settings
from app.modules.identity.dependencies import CurrentUserDep
from app.modules.insights.dependencies import DashboardServiceDep
from app.modules.insights.schemas import (
    OwnerDashboardEnvelope,
    StaffDashboardEnvelope,
    owner_dashboard,
    staff_dashboard,
)

router = APIRouter(tags=["insights"])


def _settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def _image_base_url(request: Request) -> str | None:
    settings = _settings(request)
    base = settings.supabase_url.strip().rstrip("/")
    if not base:
        return None
    return f"{base}/storage/v1/object/public/{settings.storage_bucket}"


@router.get(
    "/dashboard",
    response_model=OwnerDashboardEnvelope | StaffDashboardEnvelope,
    summary="Role-aware dashboard aggregates",
)
async def get_dashboard(
    request: Request,
    user: CurrentUserDep,
    service: DashboardServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
    compare: Annotated[
        bool | None,
        Query(description="Owner comparison deltas; default true, ignored for Staff"),
    ] = None,
) -> OwnerDashboardEnvelope | StaffDashboardEnvelope:
    data = await service.get_dashboard(
        user,
        from_date=from_date,
        to_date=to_date,
        compare=compare,
    )
    image_base_url = _image_base_url(request)
    if user.is_owner:
        return OwnerDashboardEnvelope(data=owner_dashboard(data, image_base_url=image_base_url))
    return StaffDashboardEnvelope(data=staff_dashboard(data, image_base_url=image_base_url))
