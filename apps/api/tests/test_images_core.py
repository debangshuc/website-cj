"""BE-CAT-03 image processor: magic bytes, EXIF strip, resize and WebP limits."""

from __future__ import annotations

import io

import pytest
from PIL import Image
from tests.image_support import jpeg_with_orientation, make_image_bytes

from app.core.images import (
    ImageTooLargeError,
    InvalidImageError,
    detect_image_mime_type,
    process_image,
)

MAX_BYTES = 1_048_576


@pytest.mark.parametrize(
    ("image_format", "mime"),
    [
        ("JPEG", "image/jpeg"),
        ("PNG", "image/png"),
        ("WEBP", "image/webp"),
    ],
)
def test_supported_formats_become_resized_webp(image_format: str, mime: str) -> None:
    source = make_image_bytes(image_format)

    processed = process_image(source, max_bytes=MAX_BYTES)

    assert processed.mime_type == "image/webp"
    assert processed.source_mime_type == mime
    assert len(processed.data) <= MAX_BYTES
    with Image.open(io.BytesIO(processed.data)) as image:
        assert image.format == "WEBP"
        assert image.size == (1600, 800)
        assert len(image.getexif()) == 0


def test_exif_orientation_is_applied_then_stripped() -> None:
    processed = process_image(jpeg_with_orientation(), max_bytes=MAX_BYTES)

    with Image.open(io.BytesIO(processed.data)) as image:
        assert image.size == (20, 40)
        assert len(image.getexif()) == 0


def test_png_transparency_is_kept() -> None:
    image = Image.new("RGBA", (32, 32), (255, 0, 0, 0))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    processed = process_image(buffer.getvalue(), max_bytes=MAX_BYTES)

    with Image.open(io.BytesIO(processed.data)) as result:
        assert result.mode == "RGBA"


@pytest.mark.parametrize(
    "payload",
    [
        b"",
        b"not an image at all",
        b"\xff\xd8\xffstill-not-a-jpeg",
        b"\x89PNG\r\n\x1a\ntruncated",
        b"RIFF0000WEBPnot-real",
    ],
)
def test_magic_bytes_and_decoding_reject_invalid_payloads(payload: bytes) -> None:
    with pytest.raises(InvalidImageError):
        process_image(payload, max_bytes=MAX_BYTES)


def test_magic_byte_detection() -> None:
    assert detect_image_mime_type(make_image_bytes("JPEG")) == "image/jpeg"
    assert detect_image_mime_type(make_image_bytes("PNG", size=(8, 8))) == "image/png"
    assert detect_image_mime_type(make_image_bytes("WEBP", size=(8, 8))) == "image/webp"
    assert detect_image_mime_type(b"GIF89a") is None


def test_encoder_reports_when_it_cannot_fit_the_budget() -> None:
    source = make_image_bytes("JPEG", size=(64, 64), noise=True)

    with pytest.raises(ImageTooLargeError):
        process_image(source, max_bytes=1)
