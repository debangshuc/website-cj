"""In-memory activity repository for API tests.

The fake mirrors the repository contract: inclusive UTC boundaries (already
resolved from IST dates by the service), exact action or action-group prefix,
actor id or case-insensitive name fragment, entity type, newest-first order and
pagination. Real SQL boundaries and JSONB sanitization are covered by
`test_activity_db.py` against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

from app.modules.insights.activity_models import ActivityFilters, ActivityRecord


def make_entry(
    *,
    created_at: datetime,
    action: str,
    entity_type: str,
    summary: str,
    actor_id: UUID | None,
    actor_name: str,
    entity_id: UUID | None = None,
    metadata: dict[str, object] | None = None,
    entry_id: UUID | None = None,
) -> ActivityRecord:
    return ActivityRecord(
        id=entry_id or uuid4(),
        actor_id=actor_id,
        actor_name=actor_name,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary,
        metadata=metadata or {},
        created_at=created_at.astimezone(UTC),
    )


class FakeActivityRepository:
    """Serve filtered activity rows from an in-memory list."""

    def __init__(self, *entries: ActivityRecord) -> None:
        self.entries = list(entries)
        self.calls: list[ActivityFilters] = []

    async def search(
        self,
        filters: ActivityFilters,
    ) -> tuple[Sequence[ActivityRecord], int]:
        self.calls.append(filters)
        rows = [entry for entry in self.entries if self._matches(entry, filters)]
        rows.sort(key=lambda entry: (entry.created_at, str(entry.id)), reverse=True)
        start = filters.offset
        return rows[start : start + filters.page_size], len(rows)

    @staticmethod
    def _matches(entry: ActivityRecord, filters: ActivityFilters) -> bool:
        if not filters.start_utc <= entry.created_at < filters.end_utc:
            return False
        if filters.actor_id is not None and entry.actor_id != filters.actor_id:
            return False
        if filters.actor_name is not None and filters.actor_name.lower() not in (
            entry.actor_name.lower()
        ):
            return False
        if filters.action is not None and entry.action != filters.action:
            return False
        if filters.action_prefix is not None and not entry.action.startswith(filters.action_prefix):
            return False
        return not (filters.entity_type is not None and entry.entity_type != filters.entity_type)


__all__ = ["FakeActivityRepository", "make_entry"]
