"""Owner-only activity endpoint (06-api-contract.md §11).

`GET /reports/activity` is newest first and paginated 25 by default. It accepts
the shared report date range plus actor, action and entity filters. `activity.view`
is an Owner-only permission, so Staff receives `403 FORBIDDEN` before any query
runs. An empty result is a normal page with `total: 0`, not a 404.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.modules.identity.dependencies import CurrentUserDep
from app.modules.insights.activity_schemas import ActivityFeedEnvelope, activity_feed
from app.modules.insights.activity_service import (
    DEFAULT_ACTIVITY_PAGE_SIZE,
    MAX_ACTIVITY_PAGE_SIZE,
)
from app.modules.insights.dependencies import ActivityServiceDep

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get(
    "/activity",
    response_model=ActivityFeedEnvelope,
    summary="Owner-only activity log with filters and pagination",
)
async def get_activity(
    user: CurrentUserDep,
    service: ActivityServiceDep,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date; default 30 days ago"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date; default today"),
    ] = None,
    actor: Annotated[
        str | None,
        Query(description="Actor profile id or a name fragment"),
    ] = None,
    action: Annotated[
        str | None,
        Query(description="Exact action (sale.created) or action group (sale)"),
    ] = None,
    entity_type: Annotated[
        str | None,
        Query(description="product, sale, category, payment_method, settings, user or export"),
    ] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[
        int,
        Query(ge=1, le=MAX_ACTIVITY_PAGE_SIZE, description="Default 25, maximum 100"),
    ] = DEFAULT_ACTIVITY_PAGE_SIZE,
) -> ActivityFeedEnvelope:
    result = await service.list_activity(
        user,
        from_date=from_date,
        to_date=to_date,
        actor=actor,
        action=action,
        entity_type=entity_type,
        page=page,
        page_size=page_size,
    )
    return activity_feed(result)


__all__ = ["router"]
