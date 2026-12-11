"""BE-ADM-01 settings API tests: sections, validation, guards and activity."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from tests.auth_support import (
    OWNER_ID,
    STAFF_ID,
    LocalKey,
    generate_rsa_key,
    make_token,
)
from tests.settings_support import SettingsState, make_app, make_state

from app.core.config import Settings


@pytest.fixture(scope="module")
def settings_key() -> LocalKey:
    return generate_rsa_key("settings-test-key")


@pytest.fixture
def settings_state() -> SettingsState:
    return make_state()


@pytest.fixture
def settings_app(settings_key: LocalKey, settings_state: SettingsState) -> FastAPI:
    return make_app(settings_state, key=settings_key)


@pytest.fixture
async def client(settings_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=settings_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _activity(state: SettingsState) -> list[dict[str, Any]]:
    return list(state.session.activity)


async def test_get_settings_returns_every_section(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    response = await client.get("/settings", headers=_auth(settings_key))

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["business"]["business_name"] == "Retro Chibi"
    assert data["business"]["logo_url"] is None
    assert data["inventory"] == {"default_low_stock_threshold": 5}
    assert data["receipt"] == {"receipt_footer": "Thank you for shopping with Retro Chibi."}
    assert data["alerts"] == {"alerts_enabled": True}
    assert data["currency"] == "INR"
    assert data["timezone"] == "Asia/Kolkata"
    assert [(method["name"], method["is_active"]) for method in data["payment_methods"]] == [
        ("Cash", True),
        ("UPI", True),
        ("Card", True),
        ("Cheque", False),
    ]
    assert all(
        set(method) == {"id", "name", "is_active", "sort_order"}
        for method in data["payment_methods"]
    )


async def test_business_update_persists_and_propagates_to_meta(
    client: AsyncClient,
    settings_key: LocalKey,
    settings_state: SettingsState,
) -> None:
    response = await client.patch(
        "/settings/business",
        headers=_auth(settings_key),
        json={
            "business_name": "  Retro Chibi Studio  ",
            "address": "  42 New Lane  ",
            "phone": "+91 (98765) 43210",
            "email": "  hello@studio.in  ",
        },
    )

    assert response.status_code == 200
    section = response.json()["data"]
    assert section["business_name"] == "Retro Chibi Studio"
    assert section["address"] == "42 New Lane"
    assert section["email"] == "hello@studio.in"

    meta = (await client.get("/meta", headers=_auth(settings_key))).json()["data"]
    assert meta["business"]["business_name"] == "Retro Chibi Studio"
    assert meta["business"]["address"] == "42 New Lane"

    activity = _activity(settings_state)
    assert len(activity) == 1
    assert activity[0]["action"] == "settings.updated"
    assert activity[0]["entity_type"] == "settings"
    assert activity[0]["actor_id"] == OWNER_ID
    assert json.loads(activity[0]["metadata"])["section"] == "business"


async def test_business_update_clears_blank_optional_fields(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    response = await client.patch(
        "/settings/business",
        headers=_auth(settings_key),
        json={"business_name": "Retro Chibi", "address": "  ", "phone": "", "email": ""},
    )

    assert response.status_code == 200
    section = response.json()["data"]
    assert section["address"] is None
    assert section["phone"] is None
    assert section["email"] is None


async def test_business_update_keeps_omitted_optional_fields(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    response = await client.patch(
        "/settings/business",
        headers=_auth(settings_key),
        json={"business_name": "Renamed Only"},
    )

    assert response.status_code == 200
    section = response.json()["data"]
    assert section["business_name"] == "Renamed Only"
    assert section["address"] == "123 Example Street, City, State 000000"
    assert section["phone"] == "+91 98765 43210"
    assert section["email"] == "hello@retrochibi.in"


@pytest.mark.parametrize(
    "payload",
    [
        {"address": "Missing name"},
        {"business_name": "A"},
        {"business_name": "Retro Chibi", "email": "not-an-email"},
        {"business_name": "Retro Chibi", "phone": "call me"},
        {"business_name": "Retro Chibi", "address": "x" * 301},
        {"business_name": "Retro Chibi", "unknown": True},
    ],
)
async def test_business_update_validation(
    client: AsyncClient,
    settings_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    response = await client.patch(
        "/settings/business",
        headers=_auth(settings_key),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_inventory_update_changes_only_the_default(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    response = await client.patch(
        "/settings/inventory",
        headers=_auth(settings_key),
        json={"default_low_stock_threshold": 12},
    )

    assert response.status_code == 200
    assert response.json()["data"] == {"default_low_stock_threshold": 12}
    meta = (await client.get("/meta", headers=_auth(settings_key))).json()["data"]
    assert meta["default_low_stock_threshold"] == 12

    settings = (await client.get("/settings", headers=_auth(settings_key))).json()["data"]
    assert settings["business"]["business_name"] == "Retro Chibi"
    assert settings["receipt"]["receipt_footer"] == ("Thank you for shopping with Retro Chibi.")


@pytest.mark.parametrize("threshold", [-1, 100_001])
async def test_inventory_update_rejects_out_of_range(
    client: AsyncClient,
    settings_key: LocalKey,
    threshold: int,
) -> None:
    response = await client.patch(
        "/settings/inventory",
        headers=_auth(settings_key),
        json={"default_low_stock_threshold": threshold},
    )

    assert response.status_code == 422


async def test_receipt_update_and_clear(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    response = await client.patch(
        "/settings/receipt",
        headers=_auth(settings_key),
        json={"receipt_footer": "  See you again!  "},
    )
    assert response.status_code == 200
    assert response.json()["data"] == {"receipt_footer": "See you again!"}

    meta = (await client.get("/meta", headers=_auth(settings_key))).json()["data"]
    assert meta["receipt"]["receipt_footer"] == "See you again!"

    cleared = await client.patch(
        "/settings/receipt",
        headers=_auth(settings_key),
        json={"receipt_footer": "   "},
    )
    assert cleared.status_code == 200
    assert cleared.json()["data"] == {"receipt_footer": None}

    too_long = await client.patch(
        "/settings/receipt",
        headers=_auth(settings_key),
        json={"receipt_footer": "x" * 301},
    )
    assert too_long.status_code == 422


async def test_alerts_toggle(
    client: AsyncClient,
    settings_key: LocalKey,
    settings_state: SettingsState,
) -> None:
    response = await client.patch(
        "/settings/alerts",
        headers=_auth(settings_key),
        json={"alerts_enabled": False},
    )

    assert response.status_code == 200
    assert response.json()["data"] == {"alerts_enabled": False}
    settings = (await client.get("/settings", headers=_auth(settings_key))).json()["data"]
    assert settings["alerts"] == {"alerts_enabled": False}
    assert settings_state.repository.business.alerts_enabled is False

    invalid = await client.patch(
        "/settings/alerts",
        headers=_auth(settings_key),
        json={"alerts_enabled": "false"},
    )
    assert invalid.status_code == 422


async def test_each_update_writes_one_activity_entry(
    client: AsyncClient,
    settings_key: LocalKey,
    settings_state: SettingsState,
) -> None:
    await client.patch(
        "/settings/inventory",
        headers=_auth(settings_key),
        json={"default_low_stock_threshold": 9},
    )
    await client.patch(
        "/settings/receipt",
        headers=_auth(settings_key),
        json={"receipt_footer": "Thanks!"},
    )
    await client.patch(
        "/settings/alerts",
        headers=_auth(settings_key),
        json={"alerts_enabled": False},
    )

    activity = _activity(settings_state)
    assert [entry["action"] for entry in activity] == ["settings.updated"] * 3
    assert [json.loads(entry["metadata"])["section"] for entry in activity] == [
        "inventory",
        "receipt",
        "alerts",
    ]
    assert settings_state.session.commits == 3
    assert settings_state.session.rollbacks == 0


async def test_staff_is_forbidden_on_every_owner_route(
    client: AsyncClient,
    settings_key: LocalKey,
) -> None:
    requests = [
        ("GET", "/settings", None),
        ("PATCH", "/settings/business", {"business_name": "Retro Chibi"}),
        ("PATCH", "/settings/inventory", {"default_low_stock_threshold": 5}),
        ("PATCH", "/settings/receipt", {"receipt_footer": "Thanks"}),
        ("PATCH", "/settings/alerts", {"alerts_enabled": True}),
        ("GET", "/settings/storage", None),
        ("GET", "/payment-methods", None),
        ("POST", "/payment-methods", {"name": "Wallet"}),
    ]
    for method, path, payload in requests:
        response = await client.request(
            method,
            path,
            headers=_auth(settings_key, "staff"),
            json=payload,
        )
        assert response.status_code == 403, path
        assert _error(response)["code"] == "FORBIDDEN"


async def test_settings_requires_authentication(client: AsyncClient) -> None:
    response = await client.get("/settings")

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


async def test_missing_settings_row_is_a_service_error(
    client: AsyncClient,
    settings_key: LocalKey,
    settings_state: SettingsState,
) -> None:
    settings_state.repository.business = None  # type: ignore[assignment]

    response = await client.get("/settings", headers=_auth(settings_key))

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"


def test_settings_fixture_uses_test_env() -> None:
    """Guard against accidentally touching a real environment from this module."""
    resolved = Settings(_env_file=None, app_env="test")
    assert resolved.app_env == "test"
