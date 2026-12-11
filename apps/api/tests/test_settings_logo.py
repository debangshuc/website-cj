"""BE-ADM-01 business logo tests: image pipeline, replace/remove, quota, guards.

The real `core.images` pipeline runs on generated images; storage is a fake adapter,
so no network or hosted bucket is touched.
"""

from __future__ import annotations

import io
import json
import re
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
from tests.auth_support import (
    OWNER_ID,
    STAFF_ID,
    LocalKey,
    generate_rsa_key,
    make_token,
)
from tests.image_support import make_image_bytes
from tests.settings_support import SettingsState, make_app, make_state

from app.core.config import Settings
from app.core.storage import StorageError

LOGO_PATH_PATTERN = re.compile(r"^branding/[0-9a-f]{32}\.webp$")


@pytest.fixture(scope="module")
def logo_key() -> LocalKey:
    return generate_rsa_key("logo-test-key")


@pytest.fixture
def logo_state() -> SettingsState:
    return make_state()


@pytest.fixture
def logo_app(logo_key: LocalKey, logo_state: SettingsState) -> FastAPI:
    return make_app(logo_state, key=logo_key)


@pytest.fixture
async def client(logo_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=logo_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


async def _upload(
    client: AsyncClient,
    key: LocalKey,
    *,
    name: str = "logo.png",
    content_type: str = "image/png",
    data: bytes | None = None,
    role: str = "owner",
) -> Any:
    return await client.post(
        "/settings/logo",
        headers=_auth(key, role),
        files={"file": (name, data if data is not None else make_image_bytes("PNG"), content_type)},
    )


async def test_logo_upload_uses_the_image_pipeline(
    client: AsyncClient,
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    response = await _upload(client, logo_key, data=make_image_bytes("JPEG"))

    assert response.status_code == 200
    data = response.json()["data"]
    logo_url = data["business"]["logo_url"]
    assert logo_url is not None
    assert logo_url.startswith(
        "https://test-project.supabase.co/storage/v1/object/public/product-images/branding/"
    )
    path = logo_state.repository.business.logo_path
    assert path is not None
    assert LOGO_PATH_PATTERN.fullmatch(path)

    stored = logo_state.storage.objects[path]
    with Image.open(io.BytesIO(stored)) as image:
        assert image.format == "WEBP"
        assert max(image.size) <= 1600
    assert logo_state.storage.puts[0]["content_type"] == "image/webp"

    activity = logo_state.session.activity
    assert activity[-1]["action"] == "settings.updated"
    metadata = json.loads(activity[-1]["metadata"])
    assert metadata["section"] == "business"
    assert metadata["changed_fields"] == ["logo"]


async def test_logo_replace_deletes_the_previous_object(
    client: AsyncClient,
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    assert (await _upload(client, logo_key)).status_code == 200
    first_path = logo_state.repository.business.logo_path
    assert first_path is not None

    assert (await _upload(client, logo_key)).status_code == 200
    second_path = logo_state.repository.business.logo_path
    assert second_path is not None
    assert second_path != first_path
    assert first_path in logo_state.storage.deletes
    assert first_path not in logo_state.storage.objects

    metadata = json.loads(logo_state.session.activity[-1]["metadata"])
    assert metadata["replaced"] is True


async def test_logo_remove_clears_path_and_object(
    client: AsyncClient,
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    assert (await _upload(client, logo_key)).status_code == 200
    path = logo_state.repository.business.logo_path
    assert path is not None

    response = await client.delete("/settings/logo", headers=_auth(logo_key))

    assert response.status_code == 204
    assert logo_state.repository.business.logo_path is None
    assert path not in logo_state.storage.objects
    assert logo_state.session.activity[-1]["summary"] == "Removed the business logo"

    meta = (await client.get("/meta", headers=_auth(logo_key))).json()["data"]
    assert meta["business"]["logo_url"] is None


async def test_logo_remove_is_idempotent_without_activity(
    client: AsyncClient,
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    response = await client.delete("/settings/logo", headers=_auth(logo_key))

    assert response.status_code == 204
    assert logo_state.session.activity == []


async def test_logo_rejects_non_images(
    client: AsyncClient,
    logo_key: LocalKey,
) -> None:
    response = await _upload(
        client,
        logo_key,
        name="logo.txt",
        content_type="text/plain",
        data=b"definitely not an image",
    )

    assert response.status_code == 415
    assert _error(response)["code"] == "INVALID_IMAGE_TYPE"


async def test_logo_rejects_empty_uploads(
    client: AsyncClient,
    logo_key: LocalKey,
) -> None:
    response = await _upload(client, logo_key, data=b"")

    assert response.status_code == 415
    assert _error(response)["code"] == "INVALID_IMAGE_TYPE"


async def test_logo_upload_blocks_at_the_storage_budget(
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    logo_state.storage.extra_bytes = 1_048_575
    application = make_app(
        logo_state,
        key=logo_key,
        settings=Settings(
            _env_file=None,
            app_env="test",
            log_level="warning",
            cors_origins="http://localhost:3000",
            supabase_url="https://test-project.supabase.co",
            supabase_service_role_key="test-service-role-key",
            storage_limit_bytes=1_048_576,
        ),
    )
    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        response = await _upload(http_client, logo_key)

    assert response.status_code == 507
    assert _error(response)["code"] == "STORAGE_LIMIT_REACHED"
    assert logo_state.repository.business.logo_path is None
    assert logo_state.storage.puts == []


async def test_logo_storage_failure_does_not_change_the_row(
    client: AsyncClient,
    logo_key: LocalKey,
    logo_state: SettingsState,
) -> None:
    logo_state.storage.put_error = StorageError(503, "down")

    response = await _upload(client, logo_key)

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"
    assert logo_state.repository.business.logo_path is None
    assert logo_state.session.activity == []


async def test_staff_cannot_change_the_logo(
    client: AsyncClient,
    logo_key: LocalKey,
) -> None:
    upload = await _upload(client, logo_key, role="staff")
    remove = await client.delete("/settings/logo", headers=_auth(logo_key, "staff"))

    assert upload.status_code == 403
    assert remove.status_code == 403
