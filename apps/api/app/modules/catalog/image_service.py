"""Product image upload and removal (09-business-rules.md §3.7, 06-api-contract §8).

The image bytes are normalised in memory, checked against the storage budget, written
through the storage adapter and only then recorded on the product. Replacing an image
deletes the previous object after the database commit; a failed database write removes
the newly written object. The service never receives or returns storage credentials.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.core.images import ImageTooLargeError, InvalidImageError, process_image
from app.core.logging import get_logger
from app.core.storage import (
    StorageAdapter,
    StorageError,
    StorageNotConfiguredError,
)
from app.modules.catalog.models import ProductRecord, ProductRepository

logger = get_logger("app.catalog.images")

_STORAGE_UNAVAILABLE_MESSAGE = "Image storage is unavailable."
_STORAGE_NOT_CONFIGURED_MESSAGE = "Image storage is not configured."
_STORAGE_FULL_MESSAGE = "Image storage is full. Remove unused images before uploading another."


class ProductImageService:
    """Owner-only product image lifecycle."""

    def __init__(
        self,
        repository: ProductRepository,
        session: AsyncSession,
        storage: StorageAdapter,
        *,
        max_image_bytes: int,
        storage_limit_bytes: int,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._repository = repository
        self._session = session
        self._storage = storage
        self._max_image_bytes = max_image_bytes
        self._storage_limit_bytes = storage_limit_bytes
        self._activity = activity or SqlActivityWriter(session)

    @asynccontextmanager
    async def _mutation(self) -> AsyncIterator[None]:
        try:
            yield
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def upload_image(
        self,
        user: CurrentUser,
        product_id: UUID,
        data: bytes,
    ) -> ProductRecord:
        """Validate, normalise and replace the product's single image."""
        record = await self._get_product(product_id)

        try:
            processed = process_image(data, max_bytes=self._max_image_bytes)
        except InvalidImageError as exc:
            raise ApiError("INVALID_IMAGE_TYPE", str(exc)) from exc
        except ImageTooLargeError as exc:
            raise ApiError("IMAGE_TOO_LARGE", str(exc)) from exc

        old_path = record.image_path
        old_size = await self._object_size(old_path) if old_path else 0
        usage = await self._usage_bytes()
        projected = usage - old_size + len(processed.data)
        if projected > self._storage_limit_bytes:
            raise ApiError("STORAGE_LIMIT_REACHED", _STORAGE_FULL_MESSAGE)

        new_path = f"products/{product_id}/{uuid4().hex}.webp"
        await self._put_object(new_path, processed.data)

        try:
            async with self._mutation():
                updated = await self._repository.set_image_path(
                    product_id,
                    new_path,
                    actor_id=user.id,
                )
                if updated is None:
                    raise ApiError("NOT_FOUND", "Product not found.")
                await self._activity.record(
                    ActivityEntry(
                        actor_id=user.id,
                        actor_name=user.full_name,
                        action="product.image_updated",
                        entity_type="product",
                        entity_id=updated.id,
                        summary=f"Updated image for product {updated.name} ({updated.sku})",
                        metadata={
                            "sku": updated.sku,
                            "replaced": old_path is not None,
                            "bytes": len(processed.data),
                        },
                    )
                )
        except Exception:
            await self._delete_quietly(new_path)
            raise

        if old_path is not None:
            await self._delete_quietly(old_path)
        return updated

    async def remove_image(self, user: CurrentUser, product_id: UUID) -> ProductRecord:
        """Clear the image path, then delete the object (idempotent when unset)."""
        record = await self._get_product(product_id)
        if record.image_path is None:
            # Nothing to change; do not write a misleading activity entry.
            return record

        old_path = record.image_path
        async with self._mutation():
            updated = await self._repository.set_image_path(
                product_id,
                None,
                actor_id=user.id,
            )
            if updated is None:
                raise ApiError("NOT_FOUND", "Product not found.")
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.image_removed",
                    entity_type="product",
                    entity_id=updated.id,
                    summary=f"Removed image from product {updated.name} ({updated.sku})",
                    metadata={"sku": updated.sku},
                )
            )

        await self._delete_quietly(old_path)
        return updated

    async def _get_product(self, product_id: UUID) -> ProductRecord:
        record = await self._repository.get_by_id(product_id)
        if record is None:
            raise ApiError("NOT_FOUND", "Product not found.")
        return record

    async def _usage_bytes(self) -> int:
        try:
            return await self._storage.usage_bytes()
        except StorageNotConfiguredError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_NOT_CONFIGURED_MESSAGE) from exc
        except StorageError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_UNAVAILABLE_MESSAGE) from exc

    async def _object_size(self, path: str) -> int:
        try:
            return await self._storage.object_size(path) or 0
        except StorageNotConfiguredError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_NOT_CONFIGURED_MESSAGE) from exc
        except StorageError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_UNAVAILABLE_MESSAGE) from exc

    async def _put_object(self, path: str, data: bytes) -> None:
        try:
            await self._storage.put_object(path, data, content_type="image/webp")
        except StorageNotConfiguredError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_NOT_CONFIGURED_MESSAGE) from exc
        except StorageError as exc:
            if exc.status_code == 413:
                raise ApiError(
                    "IMAGE_TOO_LARGE",
                    "The image is too large for image storage.",
                ) from exc
            if exc.status_code in {507, 409}:
                raise ApiError("STORAGE_LIMIT_REACHED", _STORAGE_FULL_MESSAGE) from exc
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_UNAVAILABLE_MESSAGE) from exc

    async def _delete_quietly(self, path: str) -> None:
        try:
            await self._storage.delete_object(path)
        except StorageError:
            # The database already points at the correct object. An orphan is
            # preferable to failing the request; the cleanup script can remove it.
            logger.warning("storage_delete_failed: %s", path)
