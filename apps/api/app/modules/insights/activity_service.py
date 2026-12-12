"""Activity feed service: Owner guard, filters, pagination and metadata safety.

The feed is a read model over `activity_log` (06-api-contract.md §11,
09-business-rules.md §14). It reuses the reports date rules: inclusive IST
`from`/`to`, last 30 days by default, 731-day maximum. `actor` accepts either a
profile UUID or a name fragment; `action` accepts an exact action or an action
group prefix (`product`, `sale`, ...). Newest first.

Metadata is written by the mutation slices, but this read model still treats it
as untrusted: sensitive keys are dropped, nested objects are never echoed (so a
full request body cannot leak) and token-shaped values are redacted.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import replace
from datetime import date, datetime
from typing import Any
from uuid import UUID

from app.core.auth import CurrentUser
from app.core.dates import ist_day_end_exclusive, ist_day_start
from app.core.errors import ApiError
from app.core.permissions import require_permission
from app.modules.insights.activity_models import (
    ACTIVITY_ENTITY_TYPES,
    ActivityFilters,
    ActivityPage,
    ActivityRepository,
)
from app.modules.insights.service import resolve_dashboard_range

DEFAULT_ACTIVITY_PAGE_SIZE = 25
MAX_ACTIVITY_PAGE_SIZE = 100
MAX_ACTOR_FILTER_LENGTH = 120
MAX_ACTION_FILTER_LENGTH = 100

ACTION_GROUPS: frozenset[str] = frozenset(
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

REDACTED = "[redacted]"
_MAX_METADATA_KEYS = 30
_MAX_METADATA_TEXT = 300
_MAX_METADATA_LIST_ITEMS = 20
_MAX_METADATA_KEY_LENGTH = 64
_MAX_METADATA_CHARS = 2_000

_SENSITIVE_KEY_MARKERS: tuple[str, ...] = (
    "password",
    "passwd",
    "pwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "credential",
    "apikey",
    "privatekey",
    "session",
    "refresh",
    "bearer",
    "requestbody",
    "rawbody",
    "requestpayload",
    "body",
)

# Customer contact data is the only PII in the data model; the feed displays the
# actor snapshot and entity fields, never a customer's name, phone or address.
_PII_KEYS: frozenset[str] = frozenset(
    {
        "customername",
        "customerphone",
        "customeremail",
        "customeraddress",
        "phone",
        "address",
    }
)

_SECRET_VALUE_PATTERN = re.compile(
    r"(?i)(\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}"
    r"|\bbearer\s+\S{8,}"
    r"|\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+)"
)


class ActivityService:
    """Application service for the Owner-only activity feed."""

    def __init__(self, repository: ActivityRepository) -> None:
        self._repository = repository

    async def list_activity(
        self,
        user: CurrentUser,
        *,
        from_date: date | None,
        to_date: date | None,
        actor: str | None,
        action: str | None,
        entity_type: str | None,
        page: int,
        page_size: int,
    ) -> ActivityPage:
        """Return one sanitized page; an empty result is a valid page, not a 404."""
        require_permission(user, "activity.view")
        filters = build_activity_filters(
            from_date=from_date,
            to_date=to_date,
            actor=actor,
            action=action,
            entity_type=entity_type,
            page=page,
            page_size=page_size,
        )

        rows, total = await self._repository.search(filters)
        entries = [replace(row, metadata=sanitize_metadata(row.metadata)) for row in rows]
        return ActivityPage(
            entries=entries,
            total=total,
            page=filters.page,
            page_size=filters.page_size,
        )


def build_activity_filters(
    *,
    from_date: date | None,
    to_date: date | None,
    actor: str | None,
    action: str | None,
    entity_type: str | None,
    page: int,
    page_size: int,
) -> ActivityFilters:
    """Validate query parameters and resolve the IST range."""
    resolved_from, resolved_to = resolve_dashboard_range(from_date, to_date)

    if page < 1:
        raise ApiError("VALIDATION_ERROR", "Page must be 1 or greater.")
    if not 1 <= page_size <= MAX_ACTIVITY_PAGE_SIZE:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Choose a page size between 1 and {MAX_ACTIVITY_PAGE_SIZE}.",
        )

    actor_id, actor_name = _resolve_actor(actor)
    exact_action, action_prefix = _resolve_action(action)
    resolved_entity = _resolve_entity_type(entity_type)

    return ActivityFilters(
        start_utc=ist_day_start(resolved_from),
        end_utc=ist_day_end_exclusive(resolved_to),
        actor_id=actor_id,
        actor_name=actor_name,
        action=exact_action,
        action_prefix=action_prefix,
        entity_type=resolved_entity,
        page=page,
        page_size=page_size,
    )


def _resolve_actor(value: str | None) -> tuple[UUID | None, str | None]:
    normalized = _normalized(value)
    if normalized is None:
        return None, None
    if len(normalized) > MAX_ACTOR_FILTER_LENGTH:
        raise ApiError("VALIDATION_ERROR", "Actor filter is too long.")
    try:
        return UUID(normalized), None
    except ValueError:
        return None, normalized


def _resolve_action(value: str | None) -> tuple[str | None, str | None]:
    normalized = _normalized(value)
    if normalized is None:
        return None, None
    normalized = normalized.lower()
    if len(normalized) > MAX_ACTION_FILTER_LENGTH:
        raise ApiError("VALIDATION_ERROR", "Action filter is too long.")
    if normalized in ACTION_GROUPS:
        return None, f"{normalized}."
    return normalized, None


def _resolve_entity_type(value: str | None) -> str | None:
    normalized = _normalized(value)
    if normalized is None:
        return None
    normalized = normalized.lower()
    if normalized == "all":
        return None
    if normalized not in ACTIVITY_ENTITY_TYPES:
        raise ApiError("INVALID_FILTER", "Unsupported entity type.")
    return normalized


def _normalized(value: str | None) -> str | None:
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed or None


def _normalize_key(key: str) -> str:
    return re.sub(r"[\s_-]+", "", key.lower())


def _is_sensitive_key(key: str) -> bool:
    normalized = _normalize_key(key)
    if normalized in _PII_KEYS:
        return True
    return any(marker in normalized for marker in _SENSITIVE_KEY_MARKERS)


def _safe_text(value: str) -> str:
    cleaned = "".join(ch for ch in value if ch == "\t" or ch >= " ")
    cleaned = cleaned.strip()
    if _SECRET_VALUE_PATTERN.search(cleaned):
        return REDACTED
    if len(cleaned) > _MAX_METADATA_TEXT:
        return cleaned[: _MAX_METADATA_TEXT - 3] + "..."
    return cleaned


def _safe_scalar(value: Any) -> tuple[bool, Any]:
    """Return `(keep, value)` for a JSON scalar; containers are not echoed."""
    if value is None or isinstance(value, bool):
        return True, value
    if isinstance(value, int):
        return True, value
    if isinstance(value, float):
        if not math.isfinite(value):
            return False, None
        return True, value
    if isinstance(value, str):
        return True, _safe_text(value)
    if isinstance(value, (UUID, datetime, date)):
        return True, _safe_text(str(value))
    return False, None


def sanitize_metadata(metadata: Mapping[str, Any]) -> dict[str, Any]:
    """Project untrusted `activity_log.metadata` onto display-safe JSON values.

    Rules: sensitive/PII keys are dropped; nested objects are dropped entirely so
    a full request body can never be reflected; only scalar values and shallow
    lists of scalars survive; token-shaped strings are redacted; sizes are capped.
    """
    safe: dict[str, Any] = {}
    budget = _MAX_METADATA_CHARS

    for raw_key, raw_value in metadata.items():
        if len(safe) >= _MAX_METADATA_KEYS or budget <= 0:
            break
        key = _safe_text(raw_key)
        if not key or len(key) > _MAX_METADATA_KEY_LENGTH or _is_sensitive_key(key):
            continue

        if isinstance(raw_value, (list, tuple)):
            items: list[Any] = []
            for item in raw_value:
                if len(items) >= _MAX_METADATA_LIST_ITEMS:
                    break
                keep, cleaned = _safe_scalar(item)
                if keep:
                    items.append(cleaned)
            if not items:
                continue
            safe[key] = items
            budget -= sum(len(item) if isinstance(item, str) else 1 for item in items)
            continue

        keep, cleaned = _safe_scalar(raw_value)
        if not keep:
            continue
        safe[key] = cleaned
        budget -= len(cleaned) if isinstance(cleaned, str) else 1

    return safe


__all__ = [
    "ACTION_GROUPS",
    "DEFAULT_ACTIVITY_PAGE_SIZE",
    "MAX_ACTIVITY_PAGE_SIZE",
    "ActivityService",
    "build_activity_filters",
    "sanitize_metadata",
]
