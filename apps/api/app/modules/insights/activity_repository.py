"""SQLAlchemy read repository for the activity feed (05-data-model.md §4.9).

`activity_log` is append-only. This repository only selects, newest first, with
the validated range/actor/action/entity filters. It never mutates the table and
never joins profile data: `actor_name` is the snapshot stored on the row, so the
log stays readable after a profile is removed or renamed.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.insights.activity_models import (
    ActivityFilters,
    ActivityRecord,
)

_SELECT_COLUMNS = """
    id,
    actor_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    summary,
    metadata,
    created_at
"""


def _where_clause(filters: ActivityFilters) -> tuple[str, dict[str, Any]]:
    clauses = [
        "created_at >= :start_utc",
        "created_at < :end_utc",
    ]
    parameters: dict[str, Any] = {
        "start_utc": filters.start_utc,
        "end_utc": filters.end_utc,
    }

    if filters.actor_id is not None:
        clauses.append("actor_id = :actor_id")
        parameters["actor_id"] = filters.actor_id
    elif filters.actor_name is not None:
        # strpos avoids LIKE wildcard injection; names are matched case-insensitively.
        clauses.append("strpos(lower(actor_name), lower(:actor_name)) > 0")
        parameters["actor_name"] = filters.actor_name

    if filters.action is not None:
        clauses.append("action = :action")
        parameters["action"] = filters.action
    elif filters.action_prefix is not None:
        clauses.append("strpos(action, :action_prefix) = 1")
        parameters["action_prefix"] = filters.action_prefix

    if filters.entity_type is not None:
        clauses.append("entity_type = :entity_type")
        parameters["entity_type"] = filters.entity_type

    return " and ".join(clauses), parameters


class SqlActivityRepository:
    """Read-only activity queries for the Owner reports screen."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def search(self, filters: ActivityFilters) -> tuple[Sequence[ActivityRecord], int]:
        where, parameters = _where_clause(filters)

        count_result = await self._session.execute(
            text(f"select count(*)::int as total from public.activity_log where {where}"),
            parameters,
        )
        total = int(count_result.scalar_one())

        page_parameters = {
            **parameters,
            "limit": filters.page_size,
            "offset": filters.offset,
        }
        result = await self._session.execute(
            text(
                f"""
                select {_SELECT_COLUMNS}
                from public.activity_log
                where {where}
                order by created_at desc, id desc
                limit :limit offset :offset
                """
            ),
            page_parameters,
        )
        rows = [
            ActivityRecord(
                id=row.id,
                actor_id=row.actor_id,
                actor_name=str(row.actor_name),
                action=str(row.action),
                entity_type=str(row.entity_type),
                entity_id=row.entity_id,
                summary=str(row.summary),
                metadata=(row.metadata if isinstance(row.metadata, Mapping) else {}),
                created_at=row.created_at,
            )
            for row in result.mappings().all()
        ]
        return rows, total


__all__ = ["SqlActivityRepository"]
