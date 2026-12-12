"""Response models for the Owner activity feed (06-api-contract.md §11).

The envelope mirrors the contract's standard list shape: `data` plus
`{page, page_size, total, total_pages}`. Only display fields are serialized;
metadata has already been projected onto safe scalar values by the service.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel

from app.modules.catalog.schemas import ListMeta
from app.modules.insights.activity_models import ActivityPage, ActivityRecord


class ActivityFeedItem(BaseModel):
    id: UUID
    created_at: datetime
    actor_id: UUID | None
    actor_name: str
    action: str
    entity_type: str
    entity_id: UUID | None
    summary: str
    metadata: dict[str, Any]


class ActivityFeedEnvelope(BaseModel):
    data: list[ActivityFeedItem]
    meta: ListMeta


def activity_feed_item(record: ActivityRecord) -> ActivityFeedItem:
    return ActivityFeedItem(
        id=record.id,
        created_at=record.created_at,
        actor_id=record.actor_id,
        actor_name=record.actor_name,
        action=record.action,
        entity_type=record.entity_type,
        entity_id=record.entity_id,
        summary=record.summary,
        metadata=dict(record.metadata),
    )


def activity_feed(page: ActivityPage) -> ActivityFeedEnvelope:
    total_pages = (page.total + page.page_size - 1) // page.page_size if page.total else 0
    return ActivityFeedEnvelope(
        data=[activity_feed_item(record) for record in page.entries],
        meta=ListMeta(
            page=page.page,
            page_size=page.page_size,
            total=page.total,
            total_pages=total_pages,
        ),
    )


__all__ = [
    "ActivityFeedEnvelope",
    "ActivityFeedItem",
    "activity_feed",
    "activity_feed_item",
]
