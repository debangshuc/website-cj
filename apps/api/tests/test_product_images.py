"""BE-CAT-03 product image API tests: upload, replace, remove, roles and quota.

Runs against the in-memory catalogue repository and fake storage adapter; no
database, network or hosted bucket is touched.
"""

from __future__ import annotations

import io
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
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
from tests.catalog_support import FakeProductRepository, FakeSession, make_product
from tests.image_support import FakeStorageAdapter, make_image_bytes

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.core.images import MAX_SOURCE_BYTES
from app.core.storage import StorageError
from app.main import create_app
from app.modules.catalog.dependencies import get_catalog_repository, get_storage_adapter
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository

SERVICE_KEY = "test-service-role-key"
IMAGE_PATH_PATTERN = re.compile(r"^products/[0-9a-f-]+/[0-9a-f]{32}\.webp$")


@dataclass
class ImageState:
    repository: FakeProductRepository
    session: FakeSession
    storage: FakeStorageAdapter
    profiles: FakeProfileRepository


class FailingCommitSession(FakeSession):
    async def commit(self) -> None:
        raise RuntimeError("database write failed")


@pytest.fixture(scope="module")
def image_key() -> LocalKey:
    return generate_rsa_key("image-key")


@pytest.fixture
def image_state() -> ImageState:
    return ImageState(
        repository=FakeProductRepository(),
        session=FakeSession(),
        storage=FakeStorageAdapter(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def image_app(image_key: LocalKey, image_state: ImageState) -> FastAPI:
    settings = Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
        supabase_service_role_key=SERVICE_KEY,
    )
    application = create_app(settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=FakeJwks(image_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: image_state.session
    application.dependency_overrides[get_catalog_repository] = lambda: image_state.repository
    application.dependency_overrides[get_storage_adapter] = lambda: image_state.storage
    application.dependency_overrides[get_profile_repository] = lambda: image_state.profiles
    return application


@pytest.fixture
async def client(image_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=image_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(repository: FakeProductRepository, *, image_path: str | None = None) -> ProductRecord:
    product = make_product(name="Chibi Tote Bag", sku="SKU-000003")
    if image_path is not None:
        product = replace(product, image_path=image_path)
    repository.products[product.id] = product
    return product


async def _upload(
    client: AsyncClient,
    key: LocalKey,
    product_id: UUID,
    payload: bytes,
    *,
    filename: str = "photo.jpg",
    content_type: str = "image/jpeg",
) -> Any:
    return await client.post(
        f"/products/{product_id}/image",
        files={"file": (filename, payload, content_type)},
        headers=_auth(key),
    )


@pytest.mark.parametrize(
    ("image_format", "filename", "mime"),
    [
        ("JPEG", "photo.jpg", "image/jpeg"),
        ("PNG", "photo.png", "image/png"),
        ("WEBP", "photo.webp", "image/webp"),
    ],
)
async def test_owner_upload_returns_public_webp_url(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
    image_format: str,
    filename: str,
    mime: str,
) -> None:
    product = _seed(image_state.repository)
    source = make_image_bytes(image_format)

    response = await _upload(
        client,
        image_key,
        product.id,
        source,
        filename=filename,
        content_type=mime,
    )

    assert response.status_code == 200
    image_url = response.json()["data"]["image_url"]
    assert image_url.startswith(
        f"https://test-project.supabase.co/storage/v1/object/public/product-images/products/{product.id}/"
    )
    assert image_url.endswith(".webp")

    stored = image_state.storage.objects
    assert len(stored) == 1
    path, payload = next(iter(stored.items()))
    assert IMAGE_PATH_PATTERN.fullmatch(path)
    assert image_state.storage.puts[0]["content_type"] == "image/webp"
    assert len(payload) <= 1_048_576
    with Image.open(io.BytesIO(payload)) as image:
        assert image.format == "WEBP"
        assert image.size == (1600, 800)
        assert len(image.getexif()) == 0

    updated = image_state.repository.products[product.id]
    assert updated.image_path == path
    assert [entry["action"] for entry in image_state.session.activity] == ["product.image_updated"]
    assert f'"sku": "{product.sku}"' in image_state.session.activity[0]["metadata"]


async def test_replacing_image_deletes_previous_object(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    first = await _upload(client, image_key, product.id, make_image_bytes("JPEG"))
    assert first.status_code == 200
    first_path = image_state.repository.products[product.id].image_path
    assert first_path is not None

    second = await _upload(
        client,
        image_key,
        product.id,
        make_image_bytes("PNG", size=(800, 600)),
        filename="new.png",
        content_type="image/png",
    )

    assert second.status_code == 200
    second_path = image_state.repository.products[product.id].image_path
    assert second_path is not None
    assert second_path != first_path
    assert first_path not in image_state.storage.objects
    assert list(image_state.storage.objects) == [second_path]
    assert image_state.storage.deletes == [first_path]
    assert [entry["action"] for entry in image_state.session.activity] == [
        "product.image_updated",
        "product.image_updated",
    ]
    assert '"replaced": true' in image_state.session.activity[-1]["metadata"]


async def test_remove_clears_path_and_deletes_object(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)
    assert (
        await _upload(client, image_key, product.id, make_image_bytes("JPEG"))
    ).status_code == 200
    path = image_state.repository.products[product.id].image_path
    assert path is not None

    response = await client.delete(f"/products/{product.id}/image", headers=_auth(image_key))

    assert response.status_code == 204
    assert response.content == b""
    assert image_state.repository.products[product.id].image_path is None
    assert image_state.storage.objects == {}
    assert path in image_state.storage.deletes
    assert [entry["action"] for entry in image_state.session.activity] == [
        "product.image_updated",
        "product.image_removed",
    ]


async def test_remove_without_image_is_idempotent(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    response = await client.delete(f"/products/{product.id}/image", headers=_auth(image_key))

    assert response.status_code == 204
    assert image_state.session.activity == []
    assert image_state.storage.deletes == []


async def test_non_image_is_rejected_with_invalid_image_type(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    response = await _upload(client, image_key, product.id, b"not really an image")

    assert response.status_code == 415
    assert _error(response)["code"] == "INVALID_IMAGE_TYPE"
    assert image_state.storage.objects == {}
    assert image_state.repository.products[product.id].image_path is None


async def test_raw_upload_over_the_source_cap_is_too_large(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    response = await _upload(
        client,
        image_key,
        product.id,
        b"\xff\xd8\xff" + b"0" * MAX_SOURCE_BYTES,
    )

    assert response.status_code == 413
    assert _error(response)["code"] == "IMAGE_TOO_LARGE"
    assert image_state.storage.objects == {}


async def test_storage_quota_blocks_upload(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)
    image_state.storage.extra_bytes = 1_073_741_824

    response = await _upload(client, image_key, product.id, make_image_bytes("JPEG"))

    assert response.status_code == 507
    assert _error(response)["code"] == "STORAGE_LIMIT_REACHED"
    assert image_state.storage.objects == {}
    assert image_state.storage.puts == []
    assert image_state.session.activity == []


async def test_replacement_accounts_for_the_old_object_at_quota(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
    image_app: FastAPI,
) -> None:
    old_path = "products/p/old.webp"
    old_object = b"x" * 19_000
    image_state.storage.objects[old_path] = old_object
    product = _seed(image_state.repository, image_path=old_path)
    image_app.state.settings.storage_limit_bytes = 20_000

    response = await _upload(
        client,
        image_key,
        product.id,
        make_image_bytes("PNG", size=(64, 64)),
        filename="small.png",
        content_type="image/png",
    )

    assert response.status_code == 200
    assert old_path not in image_state.storage.objects
    assert image_state.repository.products[product.id].image_path != old_path


async def test_staff_gets_forbidden_for_upload_and_remove(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    upload = await client.post(
        f"/products/{product.id}/image",
        files={"file": ("photo.jpg", make_image_bytes("JPEG"), "image/jpeg")},
        headers=_auth(image_key, role="staff"),
    )
    remove = await client.delete(
        f"/products/{product.id}/image",
        headers=_auth(image_key, role="staff"),
    )

    assert upload.status_code == 403
    assert _error(upload)["code"] == "FORBIDDEN"
    assert remove.status_code == 403
    assert _error(remove)["code"] == "FORBIDDEN"
    assert image_state.storage.objects == {}


async def test_missing_product_returns_not_found(
    client: AsyncClient,
    image_key: LocalKey,
) -> None:
    missing = uuid4()

    upload = await _upload(client, image_key, missing, make_image_bytes("JPEG"))
    remove = await client.delete(f"/products/{missing}/image", headers=_auth(image_key))

    assert upload.status_code == 404
    assert _error(upload)["code"] == "NOT_FOUND"
    assert remove.status_code == 404
    assert _error(remove)["code"] == "NOT_FOUND"


async def test_storage_failure_keeps_the_product_unchanged(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)
    image_state.storage.put_error = StorageError(503, "unavailable")

    response = await _upload(client, image_key, product.id, make_image_bytes("JPEG"))

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"
    assert image_state.repository.products[product.id].image_path is None
    assert image_state.session.activity == []


async def test_database_failure_removes_the_new_object(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)
    image_state.session = FailingCommitSession()

    response = await _upload(client, image_key, product.id, make_image_bytes("JPEG"))

    assert response.status_code == 500
    # The fake repository mutates in memory before commit, unlike a real rollback;
    # the important guarantee here is that the newly written object is cleaned up.
    assert image_state.storage.objects == {}
    assert len(image_state.storage.puts) == 1


async def test_image_responses_never_include_the_service_key(
    client: AsyncClient,
    image_key: LocalKey,
    image_state: ImageState,
) -> None:
    product = _seed(image_state.repository)

    success = await _upload(client, image_key, product.id, make_image_bytes("JPEG"))
    failure = await _upload(client, image_key, uuid4(), b"bad")

    assert SERVICE_KEY not in success.text
    assert SERVICE_KEY not in failure.text
