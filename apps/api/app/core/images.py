"""Server-side image validation and normalisation (09-business-rules.md §3.7).

Magic bytes are checked before Pillow sees the file. The image is then fully
decoded, oriented, resized and re-encoded as WebP. Re-encoding writes a brand-new
file, so EXIF, ICC profiles and any other upload metadata never reach storage.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Literal

from PIL import Image, ImageOps, UnidentifiedImageError

ImageMimeType = Literal["image/jpeg", "image/png", "image/webp"]

ALLOWED_IMAGE_MIME_TYPES: tuple[ImageMimeType, ...] = (
    "image/jpeg",
    "image/png",
    "image/webp",
)

MAX_IMAGE_DIMENSION = 1600
MAX_SOURCE_BYTES = 10_485_760
WEBP_QUALITY = 82
MIN_WEBP_QUALITY = 50
MIN_WEBP_EDGE = 64
MAX_SOURCE_PIXELS = 40_000_000
_DOWNSCALE_STEP = 0.85

_JPEG_MAGIC = b"\xff\xd8\xff"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_RIFF_MAGIC = b"RIFF"
_WEBP_MAGIC = b"WEBP"

_PILLOW_FORMAT_BY_MIME: dict[ImageMimeType, str] = {
    "image/jpeg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WEBP",
}


class InvalidImageError(ValueError):
    """The upload is empty, corrupt, or not a supported still image."""


class ImageTooLargeError(ValueError):
    """The image cannot be encoded within the configured byte budget."""


@dataclass(frozen=True, slots=True)
class ProcessedImage:
    """A normalised WebP payload ready for storage."""

    data: bytes
    mime_type: ImageMimeType
    width: int
    height: int
    source_mime_type: ImageMimeType


def detect_image_mime_type(data: bytes) -> ImageMimeType | None:
    """Return the supported type implied by the leading magic bytes, if any."""
    if data.startswith(_JPEG_MAGIC):
        return "image/jpeg"
    if data.startswith(_PNG_MAGIC):
        return "image/png"
    if len(data) >= 12 and data.startswith(_RIFF_MAGIC) and data[8:12] == _WEBP_MAGIC:
        return "image/webp"
    return None


def process_image(
    data: bytes,
    *,
    max_bytes: int,
    max_dimension: int = MAX_IMAGE_DIMENSION,
) -> ProcessedImage:
    """Validate, orient, downscale and re-encode an upload as WebP."""
    if not data:
        raise InvalidImageError("The file is empty.")
    if max_bytes <= 0:
        raise ValueError("max_bytes must be positive")

    source_mime = detect_image_mime_type(data)
    if source_mime is None:
        raise InvalidImageError("Use a JPG, PNG or WebP image.")

    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.format != _PILLOW_FORMAT_BY_MIME[source_mime]:
                raise InvalidImageError("The file contents do not match a supported image type.")
            width, height = source.size
            if width <= 0 or height <= 0:
                raise InvalidImageError("The image has no usable dimensions.")
            if width * height > MAX_SOURCE_PIXELS:
                raise InvalidImageError("The image dimensions are too large.")
            source.load()
            oriented = ImageOps.exif_transpose(source)
            normalised = _to_rgb_or_rgba(oriented)
            if max(normalised.size) > max_dimension:
                normalised.thumbnail(
                    (max_dimension, max_dimension),
                    Image.Resampling.LANCZOS,
                )
            payload, encoded_size = _encode_webp(normalised, max_bytes=max_bytes)
    except (InvalidImageError, ImageTooLargeError):
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError) as exc:
        raise InvalidImageError("The image could not be read. Use a JPG, PNG or WebP.") from exc

    return ProcessedImage(
        data=payload,
        mime_type="image/webp",
        width=encoded_size[0],
        height=encoded_size[1],
        source_mime_type=source_mime,
    )


def _to_rgb_or_rgba(image: Image.Image) -> Image.Image:
    """Drop palette/CMYK modes while keeping transparency when present."""
    if image.mode in {"RGB", "RGBA"}:
        return image.copy()
    has_alpha = "A" in image.getbands() or "transparency" in image.info
    return image.convert("RGBA" if has_alpha else "RGB")


def _encode_webp(image: Image.Image, *, max_bytes: int) -> tuple[bytes, tuple[int, int]]:
    """Encode WebP, lowering quality then size until it fits the byte budget."""
    working = image
    while True:
        quality = WEBP_QUALITY
        while quality >= MIN_WEBP_QUALITY:
            buffer = io.BytesIO()
            working.save(buffer, format="WEBP", quality=quality, method=6)
            payload = buffer.getvalue()
            if len(payload) <= max_bytes:
                return payload, working.size
            quality -= 8

        if min(working.size) <= MIN_WEBP_EDGE:
            break
        working = working.resize(
            (
                max(MIN_WEBP_EDGE, int(working.width * _DOWNSCALE_STEP)),
                max(MIN_WEBP_EDGE, int(working.height * _DOWNSCALE_STEP)),
            ),
            Image.Resampling.LANCZOS,
        )

    raise ImageTooLargeError(
        "The processed image is larger than the allowed size. Use a smaller image."
    )
