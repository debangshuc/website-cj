"""Activity-writer interface for feature modules (09-business-rules.md §14).

FND-05 ships the interface and a SQL implementation only; no feature endpoint writes
activity yet. Callers own the transaction boundary and must pass metadata without
passwords, tokens or full request bodies.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

ActivityEntityType = Literal[
    "product",
    "sale",
    "category",
    "payment_method",
    "settings",
    "user",
    "export",
]

INSERT_ACTIVITY_SQL = text(
    """
    insert into public.activity_log (
      actor_id, actor_name, action, entity_type, entity_id, summary, metadata
    )
    values (
      :actor_id, :actor_name, :action, :entity_type, :entity_id, :summary,
      cast(:metadata as jsonb)
    )
    """
)


@dataclass(frozen=True, slots=True)
class ActivityEntry:
    """One append-only audit entry."""

    actor_id: UUID | None
    actor_name: str
    action: str
    entity_type: ActivityEntityType
    summary: str
    entity_id: UUID | None = None
    metadata: Mapping[str, Any] = field(default_factory=dict)


class ActivityWriter(Protocol):
    """Interface later modules depend on instead of writing `activity_log` directly."""

    async def record(self, entry: ActivityEntry) -> None: ...


class SqlActivityWriter:
    """Insert an activity row in the caller's transaction (`summary` ≤ 300 chars)."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(self, entry: ActivityEntry) -> None:
        await self._session.execute(
            INSERT_ACTIVITY_SQL,
            {
                "actor_id": entry.actor_id,
                "actor_name": entry.actor_name,
                "action": entry.action,
                "entity_type": entry.entity_type,
                "entity_id": entry.entity_id,
                "summary": entry.summary,
                "metadata": json.dumps(dict(entry.metadata), ensure_ascii=False),
            },
        )
