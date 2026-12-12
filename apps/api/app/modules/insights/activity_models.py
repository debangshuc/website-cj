"""Domain records and repository interface for the Owner activity feed.

`insights` owns no tables. The activity feed reads the append-only `activity_log`
written by the mutation slices (05-data-model.md §4.9, 09-business-rules.md §14).
Filters are resolved by `ActivityService`; the repository only applies the
validated dates, actor, action and entity filters and returns newest-first rows.
Metadata is sanitized by the service before it can reach a response.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol
from uuid import UUID

ACTIVITY_ENTITY_TYPES: frozenset[str] = frozenset(
    {
        "product",
        "sale",
        "category",
        "payment_method",
        "settings",
        "user",
        "export",
    }
)


@dataclass(frozen=True, slots=True)
class ActivityRecord:
    """One append-only audit row as stored in `activity_log`."""

    id: UUID
    actor_id: UUID | None
    actor_name: str
    action: str
    entity_type: str
    entity_id: UUID | None
    summary: str
    metadata: Mapping[str, Any]
    created_at: datetime


@dataclass(frozen=True, slots=True)
class ActivityFilters:
    """Validated filters plus the half-open UTC boundaries of the range."""

    start_utc: datetime
    end_utc: datetime
    actor_id: UUID | None
    actor_name: str | None
    action: str | None
    action_prefix: str | None
    entity_type: str | None
    page: int
    page_size: int

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


@dataclass(frozen=True, slots=True)
class ActivityPage:
    """A page of sanitized entries with the total for pagination metadata."""

    entries: Sequence[ActivityRecord]
    total: int
    page: int
    page_size: int


class ActivityRepository(Protocol):
    """Read-only persistence boundary used by `ActivityService`."""

    async def search(self, filters: ActivityFilters) -> tuple[Sequence[ActivityRecord], int]:
        """Return `(rows, total)` newest first; out-of-range pages yield no rows."""
        ...


__all__ = [
    "ACTIVITY_ENTITY_TYPES",
    "ActivityFilters",
    "ActivityPage",
    "ActivityRecord",
    "ActivityRepository",
]
