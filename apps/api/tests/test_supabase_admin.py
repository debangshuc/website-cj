"""Supabase Auth admin adapter tests (no network)."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID

import httpx
import pytest
from tests.users_support import INVITED_ID, NEW_INVITE_ID

from app.modules.admin.supabase_admin import (
    BAN_DURATION,
    HttpSupabaseAdmin,
    SupabaseAdminError,
    SupabaseAdminNotConfiguredError,
)

SERVICE_KEY = "test-service-role-key"
BASE_URL = "https://test-project.supabase.co"
REDIRECT_URL = "https://app.test/invite"


def _admin(
    handler: Any,
    *,
    service_role_key: str = SERVICE_KEY,
) -> HttpSupabaseAdmin:
    return HttpSupabaseAdmin(
        supabase_url=BASE_URL,
        service_role_key=service_role_key,
        invite_redirect_url=REDIRECT_URL,
        timeout_seconds=1.0,
        transport=httpx.MockTransport(handler),
    )


async def test_invite_posts_auth_payload_and_returns_user_id() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["request"] = request
        return httpx.Response(200, json={"id": str(NEW_INVITE_ID)})

    user_id = await _admin(handler).invite_user(
        email="new@retrochibi.in",
        full_name="New Person",
        role="staff",
    )

    assert user_id == NEW_INVITE_ID
    request = captured["request"]
    assert request.method == "POST"
    assert str(request.url.copy_with(query=None)) == f"{BASE_URL}/auth/v1/invite"
    assert request.url.params["redirect_to"] == REDIRECT_URL
    assert request.headers["apikey"] == SERVICE_KEY
    assert request.headers["authorization"] == f"Bearer {SERVICE_KEY}"
    assert json.loads(request.content) == {
        "email": "new@retrochibi.in",
        "data": {"full_name": "New Person", "role": "staff"},
    }


async def test_invite_maps_supabase_rejection() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"msg": "User already registered"})

    with pytest.raises(SupabaseAdminError) as info:
        await _admin(handler).invite_user(
            email="existing@retrochibi.in",
            full_name="Existing Person",
            role="staff",
        )

    assert info.value.status_code == 422
    assert info.value.message == "User already registered"


async def test_invite_rejects_missing_id() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"email": "new@retrochibi.in"})

    with pytest.raises(SupabaseAdminError) as info:
        await _admin(handler).invite_user(
            email="new@retrochibi.in",
            full_name="New Person",
            role="staff",
        )

    assert info.value.status_code == 502


async def test_resend_posts_to_invite_endpoint() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["request"] = request
        return httpx.Response(200, json={"id": str(INVITED_ID)})

    await _admin(handler).resend_invite(email="invited@retrochibi.in")

    request = captured["request"]
    assert request.method == "POST"
    assert str(request.url.copy_with(query=None)) == f"{BASE_URL}/auth/v1/invite"
    assert request.url.params["redirect_to"] == REDIRECT_URL
    assert json.loads(request.content) == {"email": "invited@retrochibi.in"}


@pytest.mark.parametrize(
    ("banned", "payload"),
    [
        (True, {"ban_duration": BAN_DURATION}),
        (False, {"ban_duration": "none"}),
    ],
)
async def test_set_banned_puts_ban_duration(banned: bool, payload: dict[str, str]) -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["request"] = request
        return httpx.Response(200, json={})

    await _admin(handler).set_banned(user_id=UUID(str(INVITED_ID)), banned=banned)

    request = captured["request"]
    assert request.method == "PUT"
    assert str(request.url) == f"{BASE_URL}/auth/v1/admin/users/{INVITED_ID}"
    assert json.loads(request.content) == payload


async def test_missing_configuration_raises_without_request() -> None:
    def handler(_: httpx.Request) -> httpx.Response:  # pragma: no cover - must not run
        raise AssertionError("no request should be made")

    with pytest.raises(SupabaseAdminNotConfiguredError):
        await _admin(handler, service_role_key="").invite_user(
            email="new@retrochibi.in",
            full_name="New Person",
            role="staff",
        )


async def test_network_error_maps_to_unavailable() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    with pytest.raises(SupabaseAdminError) as info:
        await _admin(handler).set_banned(user_id=INVITED_ID, banned=True)

    assert info.value.status_code == 503


async def test_non_json_error_body_is_sanitized() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="internal details")

    with pytest.raises(SupabaseAdminError) as info:
        await _admin(handler).resend_invite(email="invited@retrochibi.in")

    assert info.value.status_code == 500
    assert info.value.message == "Supabase Auth rejected the request."
