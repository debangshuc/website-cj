"""Storage adapter protocol and Supabase Storage implementation.

Feature services depend on `StorageAdapter`, never on Supabase directly, so tests can
use an in-memory fake and no network/hosted bucket is required. The service-role key
is read from settings and is never returned, logged or included in an error message.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Protocol, cast

import httpx

_LIST_PAGE_SIZE = 100
_MAX_FOLDER_DEPTH = 8
_ERROR_MESSAGE_LIMIT = 200


class StorageError(Exception):
    """Supabase Storage rejected the request or could not be reached."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class StorageNotConfiguredError(StorageError):
    """The project URL or service-role key is missing."""

    def __init__(self) -> None:
        super().__init__(503, "Storage is not configured.")


class StorageAdapter(Protocol):
    """Object operations feature modules depend on."""

    async def put_object(self, path: str, data: bytes, *, content_type: str) -> None: ...

    async def delete_object(self, path: str) -> None: ...

    async def usage_bytes(self) -> int: ...

    async def object_count(self) -> int: ...

    async def object_size(self, path: str) -> int | None: ...


def _error_message(response: httpx.Response) -> str:
    """A short, safe diagnostics message; never echoes credentials."""
    try:
        payload: Any = response.json()
    except ValueError:
        return "Supabase Storage rejected the request."
    if isinstance(payload, dict):
        mapping = cast(dict[str, Any], payload)
        for key in ("message", "error", "msg"):
            value = mapping.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:_ERROR_MESSAGE_LIMIT]
    return "Supabase Storage rejected the request."


def _entry_size(entry: Mapping[str, Any]) -> int | None:
    metadata = entry.get("metadata")
    if not isinstance(metadata, Mapping):
        return None
    size = cast(Mapping[str, Any], metadata).get("size")
    if isinstance(size, bool):
        return None
    if isinstance(size, int):
        return size
    if isinstance(size, str) and size.isdigit():
        return int(size)
    return None


class HttpSupabaseStorage:
    """HTTP adapter over the Supabase Storage REST API.

    `transport` exists so tests can use `httpx.MockTransport`; production leaves it
    as `None` and uses the default network transport.
    """

    def __init__(
        self,
        *,
        supabase_url: str,
        service_role_key: str,
        bucket: str,
        timeout_seconds: float = 10.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = supabase_url.strip().rstrip("/")
        self._service_role_key = service_role_key.strip()
        self._bucket = bucket.strip()
        self._timeout_seconds = timeout_seconds
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._base_url and self._service_role_key and self._bucket)

    def _headers(self, *, content_type: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self._service_role_key,
            "Authorization": f"Bearer {self._service_role_key}",
            "Accept": "application/json",
        }
        if content_type is not None:
            headers["Content-Type"] = content_type
        return headers

    def _object_url(self, path: str) -> str:
        return f"{self._base_url}/storage/v1/object/{self._bucket}/{path}"

    async def _request(
        self,
        method: str,
        url: str,
        *,
        content: bytes | None = None,
        json: Mapping[str, Any] | None = None,
        content_type: str | None = None,
        extra_headers: Mapping[str, str] | None = None,
        allow_not_found: bool = False,
    ) -> httpx.Response:
        if not self.configured:
            raise StorageNotConfiguredError()

        headers = self._headers(content_type=content_type)
        if extra_headers is not None:
            headers.update(extra_headers)

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout_seconds,
                transport=self._transport,
            ) as client:
                response = await client.request(
                    method,
                    url,
                    headers=headers,
                    content=content,
                    json=json,
                )
        except httpx.HTTPError as exc:
            raise StorageError(503, "Supabase Storage is unavailable.") from exc

        if allow_not_found and response.status_code == 404:
            return response
        if response.status_code >= 400:
            raise StorageError(response.status_code, _error_message(response))
        return response

    async def put_object(self, path: str, data: bytes, *, content_type: str) -> None:
        await self._request(
            "POST",
            self._object_url(path),
            content=data,
            content_type=content_type,
            extra_headers={"x-upsert": "false"},
        )

    async def delete_object(self, path: str) -> None:
        # Missing objects are already in the desired state (idempotent replace/remove).
        await self._request(
            "DELETE",
            self._object_url(path),
            allow_not_found=True,
        )

    async def _list_objects(
        self,
        prefix: str,
        *,
        offset: int,
        limit: int = _LIST_PAGE_SIZE,
    ) -> list[dict[str, Any]]:
        response = await self._request(
            "POST",
            f"{self._base_url}/storage/v1/object/list/{self._bucket}",
            json={
                "prefix": prefix,
                "limit": limit,
                "offset": offset,
                "sortBy": {"column": "name", "order": "asc"},
            },
            content_type="application/json",
        )
        payload: Any = response.json()
        if isinstance(payload, dict):
            mapping = cast(dict[str, Any], payload)
            payload = mapping.get("data", [])
        if not isinstance(payload, list):
            raise StorageError(502, "Supabase Storage returned an invalid listing.")
        return [cast(dict[str, Any], item) for item in payload if isinstance(item, dict)]

    async def _scan_prefix(self, prefix: str, *, depth: int = 0) -> tuple[int, int]:
        """Return (bytes, object count) for every file under `prefix`."""
        if depth > _MAX_FOLDER_DEPTH:
            return 0, 0
        total = 0
        count = 0
        offset = 0
        while True:
            entries = await self._list_objects(prefix, offset=offset)
            if not entries:
                break
            for entry in entries:
                size = _entry_size(entry)
                name = entry.get("name")
                if size is not None:
                    total += size
                    count += 1
                elif entry.get("id") is None and isinstance(name, str) and name:
                    child = f"{prefix}/{name}" if prefix else name
                    child_bytes, child_count = await self._scan_prefix(
                        child,
                        depth=depth + 1,
                    )
                    total += child_bytes
                    count += child_count
            if len(entries) < _LIST_PAGE_SIZE:
                break
            offset += _LIST_PAGE_SIZE
        return total, count

    async def usage_bytes(self) -> int:
        """Total bytes used by every object in the bucket, including branding."""
        total, _ = await self._scan_prefix("")
        return total

    async def object_count(self) -> int:
        """Number of stored objects in the bucket, including branding."""
        _, count = await self._scan_prefix("")
        return count

    async def object_size(self, path: str) -> int | None:
        """Size of one object, or ``None`` when it does not exist."""
        parent, _, name = path.rpartition("/")
        offset = 0
        while True:
            entries = await self._list_objects(parent, offset=offset)
            if not entries:
                return None
            for entry in entries:
                if entry.get("name") == name:
                    return _entry_size(entry)
            if len(entries) < _LIST_PAGE_SIZE:
                return None
            offset += _LIST_PAGE_SIZE
