"""BE-ADM-01 storage usage endpoint: bytes, count, percentage, warning and guards."""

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
from tests.image_support import FakeStorageAdapter
from tests.settings_support import SettingsState, make_app, make_state

from app.core.storage import StorageError

LIMIT = 1_073_741_824


class UnavailableStorage(FakeStorageAdapter):
    async def usage_bytes(self) -> int:
        raise StorageError(503, "down")


@pytest.fixture(scope="module")
def storage_key() -> LocalKey:
    return generate_rsa_key("storage-usage-test-key")


@pytest.fixture
def storage_state() -> SettingsState:
    return make_state()


@pytest.fixture
def storage_app(storage_key: LocalKey, storage_state: SettingsState) -> FastAPI:
    return make_app(storage_state, key=storage_key)


@pytest.fixture
async def client(storage_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=storage_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


async def test_storage_usage_reports_bytes_and_image_count(
    client: AsyncClient,
    storage_key: LocalKey,
    storage_state: SettingsState,
) -> None:
    storage_state.storage.objects["products/p1/a.webp"] = b"x" * 1_000
    storage_state.storage.objects["branding/logo.webp"] = b"y" * 500

    response = await client.get("/settings/storage", headers=_auth(storage_key))

    assert response.status_code == 200
    data = response.json()["data"]
    assert data == {
        "used_bytes": 1_500,
        "limit_bytes": LIMIT,
        "used_pct": 0.0,
        "image_count": 2,
        "warning": False,
    }


async def test_empty_storage_reports_zero(
    client: AsyncClient,
    storage_key: LocalKey,
) -> None:
    data = (await client.get("/settings/storage", headers=_auth(storage_key))).json()["data"]

    assert data["used_bytes"] == 0
    assert data["image_count"] == 0
    assert data["used_pct"] == 0.0
    assert data["warning"] is False


async def test_warning_starts_at_eighty_percent(
    client: AsyncClient,
    storage_key: LocalKey,
    storage_state: SettingsState,
) -> None:
    storage_state.storage.extra_bytes = int(LIMIT * 0.79)

    below = (await client.get("/settings/storage", headers=_auth(storage_key))).json()["data"]
    assert below["used_pct"] == 79.0
    assert below["warning"] is False

    storage_state.storage.extra_bytes = int(LIMIT * 0.80)

    at_threshold = (await client.get("/settings/storage", headers=_auth(storage_key))).json()[
        "data"
    ]
    assert at_threshold["used_pct"] == 80.0
    assert at_threshold["warning"] is True


async def test_storage_unavailable_is_a_service_error(
    client: AsyncClient,
    storage_key: LocalKey,
    storage_state: SettingsState,
) -> None:
    storage_state.storage = UnavailableStorage()

    response = await client.get("/settings/storage", headers=_auth(storage_key))

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"


async def test_staff_cannot_read_storage_usage(
    client: AsyncClient,
    storage_key: LocalKey,
) -> None:
    response = await client.get("/settings/storage", headers=_auth(storage_key, "staff"))

    assert response.status_code == 403
