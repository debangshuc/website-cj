"""BE-INS-03 activity feed API tests: filters, pagination, roles, metadata, empty.

Runs against the in-memory repository in `activity_support`. Real SQL boundaries,
JSONB handling and metadata projection are covered by `test_activity_db.py`
against the disposable local PostgreSQL 18 cluster.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from tests.activity_support import FakeActivityRepository, make_entry
from tests.auth_support import (
    JWKS_URL,
    OWNER_ID,
    STAFF_ID,
    FakeJwks,
    FakeProfileRepository,
    LocalKey,
    generate_rsa_key,
    make_token,
    owner_profile,
    staff_profile,
)
from tests.catalog_support import FakeSession

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.dates import IST
from app.core.db import get_session
from app.main import create_app
from app.modules.identity.dependencies import get_profile_repository
from app.modules.insights.activity_service import sanitize_metadata
from app.modules.insights.dependencies import get_activity_repository

OWNER_NAME = "Retro Chibi Owner"
STAFF_NAME = "Riya Staff"

SENSITIVE_METADATA: dict[str, Any] = {
    "sku": "PIN-001",
    "quantity": 2,
    "reason": "Weekly count",
    "password": "not-a-real-password",
    "access_token": "not-a-real-token",
    "authorization": "Bearer not-a-real-bearer-value",
    "api_key": "not-a-real-key",
    "request_body": {"items": [{"product_id": str(uuid4()), "quantity": 2}]},
    "customer_phone": "+910000000000",
    "note": "token=not-a-real-token",
}


def _default_repository() -> FakeActivityRepository:
    return FakeActivityRepository(
        make_entry(
            created_at=datetime(2026, 12, 10, 9, 0, tzinfo=IST),
            action="product.created",
            entity_type="product",
            summary="Created product PIN-001",
            actor_id=OWNER_ID,
            actor_name=OWNER_NAME,
        ),
        make_entry(
            created_at=datetime(2026, 12, 10, 10, 30, tzinfo=IST),
            action="sale.created",
            entity_type="sale",
            summary="Recorded sale RC-000010",
            actor_id=STAFF_ID,
            actor_name=STAFF_NAME,
        ),
        make_entry(
            created_at=datetime(2026, 12, 10, 12, 0, tzinfo=IST),
            action="product.updated",
            entity_type="product",
            summary="Updated product PIN-001",
            actor_id=OWNER_ID,
            actor_name=OWNER_NAME,
        ),
        make_entry(
            created_at=datetime(2026, 12, 10, 18, 0, tzinfo=IST),
            action="product.stock_in",
            entity_type="product",
            summary="Stocked in 5 of PIN-001",
            actor_id=OWNER_ID,
            actor_name=OWNER_NAME,
            metadata=SENSITIVE_METADATA,
        ),
        # 23:55 IST on 9 Dec and 00:00 IST on 11 Dec prove the half-open IST range.
        make_entry(
            created_at=datetime(2026, 12, 9, 23, 55, tzinfo=IST),
            action="settings.updated",
            entity_type="settings",
            summary="Updated business settings",
            actor_id=OWNER_ID,
            actor_name=OWNER_NAME,
        ),
        make_entry(
            created_at=datetime(2026, 12, 11, 0, 0, tzinfo=IST),
            action="export.downloaded",
            entity_type="export",
            summary="Exported sales CSV",
            actor_id=STAFF_ID,
            actor_name=STAFF_NAME,
        ),
    )


@pytest.fixture
def activity_repository() -> FakeActivityRepository:
    return _default_repository()


@pytest.fixture(scope="module")
def activity_key() -> LocalKey:
    return generate_rsa_key("activity-key")


@pytest.fixture
def activity_app(
    activity_key: LocalKey,
    activity_repository: FakeActivityRepository,
) -> FastAPI:
    settings = Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
    )
    application = create_app(settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=FakeJwks(activity_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    profiles = FakeProfileRepository(owner_profile(), staff_profile())
    application.dependency_overrides[get_session] = lambda: FakeSession()
    application.dependency_overrides[get_activity_repository] = lambda: activity_repository
    application.dependency_overrides[get_profile_repository] = lambda: profiles
    return application


@pytest.fixture
async def client(activity_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=activity_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


async def test_newest_first_and_ist_date_boundaries(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    tenth = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10",
        headers=_auth(activity_key),
    )
    assert tenth.status_code == 200, tenth.text
    payload = tenth.json()
    assert [row["summary"] for row in payload["data"]] == [
        "Stocked in 5 of PIN-001",
        "Updated product PIN-001",
        "Recorded sale RC-000010",
        "Created product PIN-001",
    ]
    assert payload["meta"] == {"page": 1, "page_size": 25, "total": 4, "total_pages": 1}
    assert payload["data"][0]["created_at"].startswith("2026-12-10T12:30:00")

    ninth = await client.get(
        "/reports/activity?from=2026-12-09&to=2026-12-09",
        headers=_auth(activity_key),
    )
    assert ninth.status_code == 200, ninth.text
    assert [row["summary"] for row in ninth.json()["data"]] == ["Updated business settings"]

    eleventh = await client.get(
        "/reports/activity?from=2026-12-11&to=2026-12-11",
        headers=_auth(activity_key),
    )
    assert eleventh.status_code == 200, eleventh.text
    assert [row["summary"] for row in eleventh.json()["data"]] == ["Exported sales CSV"]


async def test_actor_filter_accepts_id_or_name_fragment(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    by_id = await client.get(
        f"/reports/activity?from=2026-12-10&to=2026-12-10&actor={OWNER_ID}",
        headers=_auth(activity_key),
    )
    assert by_id.status_code == 200, by_id.text
    assert [row["actor_name"] for row in by_id.json()["data"]] == [OWNER_NAME] * 3
    assert by_id.json()["meta"]["total"] == 3

    by_name = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&actor=riya",
        headers=_auth(activity_key),
    )
    assert by_name.status_code == 200, by_name.text
    rows = by_name.json()["data"]
    assert len(rows) == 1
    assert rows[0]["actor_name"] == STAFF_NAME
    assert rows[0]["action"] == "sale.created"


async def test_action_exact_and_group_filters(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    exact = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&action=product.updated",
        headers=_auth(activity_key),
    )
    assert exact.status_code == 200, exact.text
    assert [row["action"] for row in exact.json()["data"]] == ["product.updated"]

    group = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&action=product",
        headers=_auth(activity_key),
    )
    assert group.status_code == 200, group.text
    assert [row["action"] for row in group.json()["data"]] == [
        "product.stock_in",
        "product.updated",
        "product.created",
    ]


async def test_entity_filter_and_combined_filters(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    sales = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&entity_type=sale",
        headers=_auth(activity_key),
    )
    assert sales.status_code == 200, sales.text
    assert [row["entity_type"] for row in sales.json()["data"]] == ["sale"]

    combined = await client.get(
        (
            "/reports/activity?from=2026-12-10&to=2026-12-10"
            f"&actor={OWNER_ID}&action=product&entity_type=product"
        ),
        headers=_auth(activity_key),
    )
    assert combined.status_code == 200, combined.text
    assert [row["summary"] for row in combined.json()["data"]] == [
        "Stocked in 5 of PIN-001",
        "Updated product PIN-001",
        "Created product PIN-001",
    ]


async def test_pagination_metadata_and_out_of_range_page(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    second = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&page=2&page_size=2",
        headers=_auth(activity_key),
    )
    assert second.status_code == 200, second.text
    payload = second.json()
    assert [row["summary"] for row in payload["data"]] == [
        "Recorded sale RC-000010",
        "Created product PIN-001",
    ]
    assert payload["meta"] == {"page": 2, "page_size": 2, "total": 4, "total_pages": 2}

    beyond = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&page=3&page_size=2",
        headers=_auth(activity_key),
    )
    assert beyond.status_code == 200, beyond.text
    assert beyond.json()["data"] == []
    assert beyond.json()["meta"] == {
        "page": 3,
        "page_size": 2,
        "total": 4,
        "total_pages": 2,
    }


async def test_empty_range_is_a_valid_empty_page(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/activity?from=2025-01-01&to=2025-01-03",
        headers=_auth(activity_key),
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "data": [],
        "meta": {"page": 1, "page_size": 25, "total": 0, "total_pages": 0},
    }


async def test_metadata_never_contains_secrets_or_request_bodies(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    response = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-10&action=product.stock_in",
        headers=_auth(activity_key),
    )
    assert response.status_code == 200, response.text
    row = response.json()["data"][0]
    assert row["metadata"] == {
        "sku": "PIN-001",
        "quantity": 2,
        "reason": "Weekly count",
        "note": "[redacted]",
    }
    serialized = response.text
    assert "not-a-real-password" not in serialized
    assert "not-a-real-token" not in serialized
    assert "not-a-real-key" not in serialized
    assert "not-a-real-bearer-value" not in serialized
    assert "+910000000000" not in serialized
    assert "request_body" not in serialized
    assert "product_id" not in serialized


def test_sanitize_metadata_drops_nested_objects_and_redacts_token_values() -> None:
    safe = sanitize_metadata(
        {
            "note": "token=not-a-real-token",
            "jwt": "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0",
            "items": [{"product_id": "hidden"}, "visible", 3],
            "nested": {"request": {"body": "hidden"}},
            "quantity": 2,
            "customer_name": "Hidden Customer",
            "session_id": "hidden",
            "authorization": "Bearer hidden",
        }
    )
    assert safe == {
        "note": "[redacted]",
        "jwt": "[redacted]",
        "items": ["visible", 3],
        "quantity": 2,
    }


async def test_staff_gets_403_and_missing_token_gets_401(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    forbidden = await client.get("/reports/activity", headers=_auth(activity_key, "staff"))
    assert forbidden.status_code == 403, forbidden.text
    assert _error(forbidden)["code"] == "FORBIDDEN"

    anonymous = await client.get("/reports/activity")
    assert anonymous.status_code == 401, anonymous.text
    assert _error(anonymous)["code"] == "UNAUTHENTICATED"


async def test_invalid_filters_use_the_standard_error_envelope(
    client: AsyncClient,
    activity_key: LocalKey,
) -> None:
    bad_entity = await client.get(
        "/reports/activity?entity_type=invoice",
        headers=_auth(activity_key),
    )
    assert bad_entity.status_code == 422, bad_entity.text
    assert _error(bad_entity)["code"] == "INVALID_FILTER"

    reversed_range = await client.get(
        "/reports/activity?from=2026-12-10&to=2026-12-09",
        headers=_auth(activity_key),
    )
    assert reversed_range.status_code == 422, reversed_range.text
    assert _error(reversed_range)["code"] == "INVALID_FILTER"

    too_large = await client.get(
        "/reports/activity?from=2023-01-01&to=2026-01-01",
        headers=_auth(activity_key),
    )
    assert too_large.status_code == 422, too_large.text
    assert _error(too_large)["code"] == "RANGE_TOO_LARGE"

    long_action = await client.get(
        "/reports/activity",
        params={"action": "a" * 101},
        headers=_auth(activity_key),
    )
    assert long_action.status_code == 422, long_action.text
    assert _error(long_action)["code"] == "VALIDATION_ERROR"

    long_actor = await client.get(
        "/reports/activity",
        params={"actor": "a" * 121},
        headers=_auth(activity_key),
    )
    assert long_actor.status_code == 422, long_actor.text
    assert _error(long_actor)["code"] == "VALIDATION_ERROR"

    bad_page = await client.get(
        "/reports/activity?page=0",
        headers=_auth(activity_key),
    )
    assert bad_page.status_code == 422, bad_page.text
    assert _error(bad_page)["code"] == "VALIDATION_ERROR"

    bad_page_size = await client.get(
        "/reports/activity?page_size=101",
        headers=_auth(activity_key),
    )
    assert bad_page_size.status_code == 422, bad_page_size.text
    assert _error(bad_page_size)["code"] == "VALIDATION_ERROR"


async def test_default_range_is_the_last_30_days(
    client: AsyncClient,
    activity_key: LocalKey,
    activity_repository: FakeActivityRepository,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixed = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.insights.service.utcnow", lambda: fixed)

    response = await client.get("/reports/activity", headers=_auth(activity_key))
    assert response.status_code == 200, response.text
    filters = activity_repository.calls[-1]
    assert filters.start_utc.astimezone(IST).date().isoformat() == "2026-11-12"
    assert (filters.end_utc - filters.start_utc).days == 30
    # All seeded entries fall inside the default 30-day range.
    assert response.json()["meta"]["total"] == 6
    assert {row["summary"] for row in response.json()["data"]} == {
        "Created product PIN-001",
        "Recorded sale RC-000010",
        "Updated product PIN-001",
        "Stocked in 5 of PIN-001",
        "Updated business settings",
        "Exported sales CSV",
    }
