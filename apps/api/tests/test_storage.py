"""BE-CAT-03 Supabase Storage adapter tests (httpx mock, no network)."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from app.core.storage import (
    HttpSupabaseStorage,
    StorageError,
    StorageNotConfiguredError,
)

SERVICE_KEY = "test-service-role-key"
BASE_URL = "https://test-project.supabase.co"
BUCKET = "product-images"


def _storage(
    handler: Any,
    *,
    service_role_key: str = SERVICE_KEY,
    bucket: str = BUCKET,
) -> HttpSupabaseStorage:
    return HttpSupabaseStorage(
        supabase_url=BASE_URL,
        service_role_key=service_role_key,
        bucket=bucket,
        timeout_seconds=1.0,
        transport=httpx.MockTransport(handler),
    )


async def test_put_object_posts_bytes_with_service_headers() -> None:
    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["request"] = request
        return httpx.Response(200, json={"Key": "products/p/a.webp"})

    await _storage(handler).put_object(
        "products/p/a.webp",
        b"webp-bytes",
        content_type="image/webp",
    )

    request = captured["request"]
    assert request.method == "POST"
    assert str(request.url) == f"{BASE_URL}/storage/v1/object/{BUCKET}/products/p/a.webp"
    assert request.headers["apikey"] == SERVICE_KEY
    assert request.headers["authorization"] == f"Bearer {SERVICE_KEY}"
    assert request.headers["content-type"] == "image/webp"
    assert request.headers["x-upsert"] == "false"
    assert request.content == b"webp-bytes"


async def test_delete_object_tolerates_missing_and_sends_delete() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(404, json={"message": "not found"})

    await _storage(handler).delete_object("products/p/old.webp")

    assert captured[0].method == "DELETE"
    assert str(captured[0].url) == f"{BASE_URL}/storage/v1/object/{BUCKET}/products/p/old.webp"


async def test_usage_walks_folders_and_sums_sizes() -> None:
    listings: dict[str, list[dict[str, Any]]] = {
        "": [
            {"name": "products", "id": None, "metadata": None},
            {"name": "branding", "id": None, "metadata": None},
        ],
        "branding": [
            {"name": "logo.webp", "id": "b1", "metadata": {"size": 100}},
        ],
        "products": [
            {"name": "p1", "id": None, "metadata": None},
        ],
        "products/p1": [
            {"name": "a.webp", "id": "p1a", "metadata": {"size": 200}},
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        return httpx.Response(200, json=listings[body["prefix"]])

    usage = await _storage(handler).usage_bytes()

    assert usage == 300


async def test_object_size_finds_the_named_object() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert json.loads(request.content)["prefix"] == "products/p1"
        return httpx.Response(
            200,
            json=[
                {"name": "a.webp", "id": "x", "metadata": {"size": "321"}},
                {"name": "b.webp", "id": "y", "metadata": {"size": 10}},
            ],
        )

    assert await _storage(handler).object_size("products/p1/a.webp") == 321


async def test_object_size_returns_none_when_missing() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[])

    assert await _storage(handler).object_size("products/p1/missing.webp") is None


async def test_not_configured_raises_without_a_request() -> None:
    storage = _storage(
        lambda _: httpx.Response(200),
        service_role_key="",
    )

    with pytest.raises(StorageNotConfiguredError):
        await storage.usage_bytes()


async def test_storage_rejection_does_not_leak_the_service_key() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"message": "permission denied"})

    with pytest.raises(StorageError) as info:
        await _storage(handler).put_object(
            "products/p/a.webp",
            b"x",
            content_type="image/webp",
        )

    assert info.value.status_code == 500
    assert info.value.message == "permission denied"
    assert SERVICE_KEY not in str(info.value)
