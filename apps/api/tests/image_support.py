"""In-memory storage adapter and deterministic image fixtures for BE-CAT-03 tests."""

from __future__ import annotations

import io
import random
from typing import Any

from PIL import Image

from app.core.storage import StorageError


class FakeStorageAdapter:
    """Mirrors `StorageAdapter` without network or a hosted bucket."""

    def __init__(self, *initial: tuple[str, bytes]) -> None:
        self.objects: dict[str, bytes] = dict(initial)
        self.extra_bytes = 0
        self.puts: list[dict[str, Any]] = []
        self.deletes: list[str] = []
        self.put_error: StorageError | None = None
        self.delete_error: StorageError | None = None

    async def put_object(self, path: str, data: bytes, *, content_type: str) -> None:
        if self.put_error is not None:
            raise self.put_error
        self.objects[path] = data
        self.puts.append(
            {
                "path": path,
                "size": len(data),
                "content_type": content_type,
            }
        )

    async def delete_object(self, path: str) -> None:
        if self.delete_error is not None:
            raise self.delete_error
        self.deletes.append(path)
        self.objects.pop(path, None)

    async def usage_bytes(self) -> int:
        return sum(len(payload) for payload in self.objects.values()) + self.extra_bytes

    async def object_count(self) -> int:
        return len(self.objects)

    async def object_size(self, path: str) -> int | None:
        payload = self.objects.get(path)
        return len(payload) if payload is not None else None


def make_image_bytes(
    image_format: str,
    *,
    size: tuple[int, int] = (2400, 1200),
    noise: bool = False,
) -> bytes:
    """Create a real image Pillow can decode; noise defeats cheap compression."""
    mode = "RGBA" if image_format == "PNG" else "RGB"
    if noise:
        rng = random.Random(7)
        raw = bytes(rng.randrange(256) for _ in range(size[0] * size[1] * 3))
        image = Image.frombytes("RGB", size, raw)
        if mode == "RGBA":
            image = image.convert("RGBA")
    else:
        image = Image.new(mode, size, (210, 125, 150))

    buffer = io.BytesIO()
    if image_format == "JPEG":
        image.save(buffer, format="JPEG", quality=90)
    elif image_format == "PNG":
        image.save(buffer, format="PNG")
    else:
        image.save(buffer, format="WEBP", quality=90)
    return buffer.getvalue()


def jpeg_with_orientation() -> bytes:
    """A 40x20 JPEG tagged to display as 20x40 (EXIF orientation 6)."""
    image = Image.new("RGB", (40, 20), (30, 60, 90))
    exif = Image.Exif()
    exif[274] = 6
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", exif=exif.tobytes())
    return buffer.getvalue()
