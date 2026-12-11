"""BE-ADM-01 `/meta` contract tests.

`/meta` must be callable by Staff and expose only receipt/display data: no cost,
inventory value, profit, users or settings-write fields.
"""

from __future__ import annotations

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
from tests.settings_support import SettingsState, default_business, make_app, make_state

from app.core.config import Settings

LOGO_PATH = "branding/0123456789abcdef0123456789abcdef.webp"


@pytest.fixture(scope="module")
def meta_key() -> LocalKey:
    return generate_rsa_key("meta-test-key")


@pytest.fixture
def meta_state() -> SettingsState:
    return make_state()


@pytest.fixture
def meta_app(meta_key: LocalKey, meta_state: SettingsState) -> FastAPI:
    return make_app(
        meta_state,
        key=meta_key,
        settings=Settings(
            _env_file=None,
            app_env="test",
            log_level="warning",
            cors_origins="http://localhost:3000",
            supabase_url="https://test-project.supabase.co/",
            supabase_service_role_key="test-service-role-key",
            max_image_bytes=1_048_576,
        ),
    )


@pytest.fixture
async def client(meta_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=meta_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _data(response: Any) -> dict[str, Any]:
    return response.json()["data"]


async def test_meta_is_available_to_staff_and_owner(
    client: AsyncClient,
    meta_key: LocalKey,
) -> None:
    for role in ("owner", "staff"):
        response = await client.get("/meta", headers=_auth(meta_key, role))
        assert response.status_code == 200
        data = _data(response)
        assert data["business"]["business_name"] == "Retro Chibi"
        assert data["timezone"] == "Asia/Kolkata"
        assert data["currency"] == "INR"
        assert data["default_low_stock_threshold"] == 5
        assert data["max_image_bytes"] == 1_048_576


async def test_meta_returns_only_active_categories_and_methods(
    client: AsyncClient,
    meta_key: LocalKey,
) -> None:
    response = await client.get("/meta", headers=_auth(meta_key))

    data = _data(response)
    assert [item["name"] for item in data["categories"]] == ["Accessories", "Apparel"]
    assert [item["name"] for item in data["payment_methods"]] == ["Cash", "UPI", "Card"]
    assert all(set(item) == {"id", "name"} for item in data["payment_methods"])
    assert all(set(item) == {"id", "name"} for item in data["categories"])


async def test_meta_exposes_receipt_display_fields_and_logo_url(
    client: AsyncClient,
    meta_key: LocalKey,
    meta_state: SettingsState,
) -> None:
    meta_state.repository.business = default_business(logo_path=LOGO_PATH)

    data = _data(await client.get("/meta", headers=_auth(meta_key)))

    assert data["business"] == {
        "business_name": "Retro Chibi",
        "address": "123 Example Street, City, State 000000",
        "phone": "+91 98765 43210",
        "email": "hello@retrochibi.in",
        "logo_url": (
            f"https://test-project.supabase.co/storage/v1/object/public/product-images/{LOGO_PATH}"
        ),
    }
    assert data["receipt"]["receipt_footer"] == "Thank you for shopping with Retro Chibi."


async def test_meta_has_no_financial_or_private_fields(
    client: AsyncClient,
    meta_key: LocalKey,
) -> None:
    response = await client.get("/meta", headers=_auth(meta_key, "staff"))

    payload = response.text
    assert "purchase_price" not in payload
    assert "inventory_value" not in payload
    assert "profit" not in payload
    assert "alerts_enabled" not in payload
    assert "logo_path" not in payload
    assert response.json()["data"]["business"]["logo_url"] is None


async def test_meta_requires_authentication(client: AsyncClient) -> None:
    response = await client.get("/meta")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHENTICATED"
