"""Settings, `/meta`, logo and payment-method service.

All mutations write one activity entry in the same transaction as the row change
(09-business-rules.md §14). Image bytes reuse `core.images` and `core.storage`; the
logo follows the product-image pipeline with a `branding/` object path.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.core.images import ImageTooLargeError, InvalidImageError, process_image
from app.core.logging import get_logger
from app.core.storage import StorageAdapter, StorageError, StorageNotConfiguredError
from app.modules.admin.settings_models import (
    BusinessSettingsRecord,
    MetaRecord,
    PaymentMethodRecord,
    PaymentMethodUpdateValues,
    SettingsRepository,
    SettingsSnapshotRecord,
    SettingsUpdateValues,
    StorageUsageRecord,
)
from app.modules.admin.settings_schemas import (
    AlertsSettingsUpdate,
    BusinessSettingsUpdate,
    InventorySettingsUpdate,
    PaymentMethodCreate,
    PaymentMethodUpdate,
    ReceiptSettingsUpdate,
)

logger = get_logger("app.admin.settings")

_STORAGE_UNAVAILABLE_MESSAGE = "Image storage is unavailable."
_STORAGE_NOT_CONFIGURED_MESSAGE = "Image storage is not configured."
_STORAGE_FULL_MESSAGE = "Image storage is full. Remove unused images before uploading another."
_SETTINGS_MISSING_MESSAGE = "Business settings are not initialised."
_WARNING_THRESHOLD_PCT = 80.0


class SettingsService:
    """Owner settings plus the Staff-safe meta payload."""

    def __init__(
        self,
        repository: SettingsRepository,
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

    async def get_meta(self) -> MetaRecord:
        business = await self._business()
        categories = await self._repository.list_active_categories()
        payment_methods = await self._repository.list_payment_methods(include_inactive=False)
        return MetaRecord(
            business=business,
            categories=tuple(categories),
            payment_methods=tuple(payment_methods),
        )

    async def get_settings(self) -> SettingsSnapshotRecord:
        business = await self._business()
        payment_methods = await self._repository.list_payment_methods(include_inactive=True)
        return SettingsSnapshotRecord(
            business=business,
            payment_methods=tuple(payment_methods),
        )

    async def update_business(
        self,
        user: CurrentUser,
        payload: BusinessSettingsUpdate,
    ) -> BusinessSettingsRecord:
        current = await self._business()
        fields = payload.model_fields_set
        address = payload.address if "address" in fields else current.address
        phone = payload.phone if "phone" in fields else current.phone
        if "email" in fields:
            email = str(payload.email) if payload.email is not None else None
        else:
            email = current.email
        values = SettingsUpdateValues(
            business_name=payload.business_name,
            address=address,
            phone=phone,
            email=email,
            default_low_stock_threshold=current.default_low_stock_threshold,
            receipt_footer=current.receipt_footer,
            alerts_enabled=current.alerts_enabled,
            actor_id=user.id,
        )
        updated = await self._apply_settings(
            user,
            values,
            section="business",
            summary="Updated business settings",
        )
        return updated

    async def update_inventory(
        self,
        user: CurrentUser,
        payload: InventorySettingsUpdate,
    ) -> BusinessSettingsRecord:
        current = await self._business()
        values = _values_from(current, actor_id=user.id)
        values = replace(values, default_low_stock_threshold=payload.default_low_stock_threshold)
        return await self._apply_settings(
            user,
            values,
            section="inventory",
            summary="Updated inventory settings",
        )

    async def update_receipt(
        self,
        user: CurrentUser,
        payload: ReceiptSettingsUpdate,
    ) -> BusinessSettingsRecord:
        current = await self._business()
        values = _values_from(current, actor_id=user.id)
        values = replace(values, receipt_footer=payload.receipt_footer)
        return await self._apply_settings(
            user,
            values,
            section="receipt",
            summary="Updated receipt settings",
        )

    async def update_alerts(
        self,
        user: CurrentUser,
        payload: AlertsSettingsUpdate,
    ) -> BusinessSettingsRecord:
        current = await self._business()
        values = _values_from(current, actor_id=user.id)
        values = replace(values, alerts_enabled=payload.alerts_enabled)
        return await self._apply_settings(
            user,
            values,
            section="alerts",
            summary="Updated alert settings",
        )

    async def upload_logo(self, user: CurrentUser, data: bytes) -> BusinessSettingsRecord:
        current = await self._business()

        try:
            processed = process_image(data, max_bytes=self._max_image_bytes)
        except InvalidImageError as exc:
            raise ApiError("INVALID_IMAGE_TYPE", str(exc)) from exc
        except ImageTooLargeError as exc:
            raise ApiError("IMAGE_TOO_LARGE", str(exc)) from exc

        old_path = current.logo_path
        old_size = await self._object_size(old_path) if old_path else 0
        usage = await self._usage_bytes()
        projected = usage - old_size + len(processed.data)
        if projected > self._storage_limit_bytes:
            raise ApiError("STORAGE_LIMIT_REACHED", _STORAGE_FULL_MESSAGE)

        new_path = f"branding/{uuid4().hex}.webp"
        await self._put_object(new_path, processed.data)

        try:
            async with self._mutation():
                updated = await self._repository.set_logo_path(
                    new_path,
                    actor_id=user.id,
                )
                if updated is None:
                    raise ApiError("SERVICE_UNAVAILABLE", _SETTINGS_MISSING_MESSAGE)
                await self._activity.record(
                    ActivityEntry(
                        actor_id=user.id,
                        actor_name=user.full_name,
                        action="settings.updated",
                        entity_type="settings",
                        summary="Updated the business logo",
                        metadata={
                            "section": "business",
                            "changed_fields": ["logo"],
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

    async def remove_logo(self, user: CurrentUser) -> BusinessSettingsRecord:
        current = await self._business()
        if current.logo_path is None:
            return current

        old_path = current.logo_path
        async with self._mutation():
            updated = await self._repository.set_logo_path(None, actor_id=user.id)
            if updated is None:
                raise ApiError("SERVICE_UNAVAILABLE", _SETTINGS_MISSING_MESSAGE)
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="settings.updated",
                    entity_type="settings",
                    summary="Removed the business logo",
                    metadata={
                        "section": "business",
                        "changed_fields": ["logo"],
                    },
                )
            )

        await self._delete_quietly(old_path)
        return updated

    async def list_payment_methods(self) -> list[PaymentMethodRecord]:
        return await self._repository.list_payment_methods(include_inactive=True)

    async def create_payment_method(
        self,
        user: CurrentUser,
        payload: PaymentMethodCreate,
    ) -> PaymentMethodRecord:
        if await self._repository.payment_method_name_exists(payload.name):
            raise _duplicate_payment_method()
        sort_order = payload.sort_order
        if sort_order is None:
            sort_order = await self._repository.next_payment_method_sort_order()

        async with self._mutation():
            created = await self._repository.insert_payment_method(
                name=payload.name,
                sort_order=sort_order,
            )
            if created is None:
                raise _duplicate_payment_method()
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="payment_method.created",
                    entity_type="payment_method",
                    entity_id=created.id,
                    summary=f"Added payment method {created.name}",
                    metadata={"name": created.name, "sort_order": created.sort_order},
                )
            )
        return created

    async def update_payment_method(
        self,
        user: CurrentUser,
        payment_method_id: UUID,
        payload: PaymentMethodUpdate,
    ) -> PaymentMethodRecord:
        current = await self._get_payment_method(payment_method_id)
        fields = payload.model_fields_set

        name = payload.name if "name" in fields else None
        if (
            name is not None
            and name.casefold() != current.name.casefold()
            and await self._repository.payment_method_name_exists(
                name,
                exclude_id=payment_method_id,
            )
        ):
            raise _duplicate_payment_method()

        values = PaymentMethodUpdateValues(
            name=name,
            sort_order=payload.sort_order if "sort_order" in fields else None,
        )

        async with self._mutation():
            updated = await self._repository.update_payment_method(payment_method_id, values)
            if updated is None:
                if name is not None and await self._repository.payment_method_name_exists(
                    name,
                    exclude_id=payment_method_id,
                ):
                    raise _duplicate_payment_method()
                raise ApiError("NOT_FOUND", "Payment method not found.")
            changed = [
                field
                for field in ("name", "sort_order")
                if getattr(current, field) != getattr(updated, field)
            ]
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="payment_method.updated",
                    entity_type="payment_method",
                    entity_id=updated.id,
                    summary=f"Updated payment method {updated.name}",
                    metadata={"name": updated.name, "changed_fields": changed},
                )
            )
        return updated

    async def deactivate_payment_method(
        self,
        user: CurrentUser,
        payment_method_id: UUID,
    ) -> PaymentMethodRecord:
        current = await self._get_payment_method(payment_method_id)
        if not current.is_active:
            return current

        async with self._mutation():
            deactivated = await self._repository.set_payment_method_active(
                payment_method_id,
                is_active=False,
                expected_active=True,
            )
            if deactivated is None:
                latest = await self._repository.get_payment_method(payment_method_id)
                if latest is None:
                    raise ApiError("NOT_FOUND", "Payment method not found.")
                if not latest.is_active:
                    return latest
                # The conditional update fails only when no other active method exists.
                raise _last_active_payment_method()
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="payment_method.deactivated",
                    entity_type="payment_method",
                    entity_id=deactivated.id,
                    summary=f"Deactivated payment method {deactivated.name}",
                    metadata={"name": deactivated.name},
                )
            )
        return deactivated

    async def reactivate_payment_method(
        self,
        user: CurrentUser,
        payment_method_id: UUID,
    ) -> PaymentMethodRecord:
        current = await self._get_payment_method(payment_method_id)
        if current.is_active:
            return current

        async with self._mutation():
            reactivated = await self._repository.set_payment_method_active(
                payment_method_id,
                is_active=True,
                expected_active=False,
            )
            if reactivated is None:
                latest = await self._repository.get_payment_method(payment_method_id)
                if latest is None:
                    raise ApiError("NOT_FOUND", "Payment method not found.")
                if latest.is_active:
                    return latest
                raise ApiError("NOT_FOUND", "Payment method not found.")
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="payment_method.reactivated",
                    entity_type="payment_method",
                    entity_id=reactivated.id,
                    summary=f"Reactivated payment method {reactivated.name}",
                    metadata={"name": reactivated.name},
                )
            )
        return reactivated

    async def storage_usage(self) -> StorageUsageRecord:
        used_bytes = await self._usage_bytes()
        image_count = await self._object_count()
        limit = self._storage_limit_bytes
        used_pct = round(used_bytes / limit * 100, 2) if limit > 0 else 0.0
        return StorageUsageRecord(
            used_bytes=used_bytes,
            limit_bytes=limit,
            used_pct=used_pct,
            image_count=image_count,
            warning=used_pct >= _WARNING_THRESHOLD_PCT,
        )

    async def _apply_settings(
        self,
        user: CurrentUser,
        values: SettingsUpdateValues,
        *,
        section: str,
        summary: str,
    ) -> BusinessSettingsRecord:
        current = await self._business()
        async with self._mutation():
            updated = await self._repository.update_settings(values)
            if updated is None:
                raise ApiError("SERVICE_UNAVAILABLE", _SETTINGS_MISSING_MESSAGE)
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="settings.updated",
                    entity_type="settings",
                    summary=summary,
                    metadata={
                        "section": section,
                        "changed_fields": _changed_fields(current, updated, section),
                    },
                )
            )
        return updated

    async def _business(self) -> BusinessSettingsRecord:
        record = await self._repository.get_business_settings()
        if record is None:
            raise ApiError("SERVICE_UNAVAILABLE", _SETTINGS_MISSING_MESSAGE)
        return record

    async def _get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord:
        record = await self._repository.get_payment_method(payment_method_id)
        if record is None:
            raise ApiError("NOT_FOUND", "Payment method not found.")
        return record

    async def _usage_bytes(self) -> int:
        try:
            return await self._storage.usage_bytes()
        except StorageNotConfiguredError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_NOT_CONFIGURED_MESSAGE) from exc
        except StorageError as exc:
            raise ApiError("SERVICE_UNAVAILABLE", _STORAGE_UNAVAILABLE_MESSAGE) from exc

    async def _object_count(self) -> int:
        try:
            return await self._storage.object_count()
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


def _values_from(
    record: BusinessSettingsRecord,
    *,
    actor_id: UUID,
) -> SettingsUpdateValues:
    return SettingsUpdateValues(
        business_name=record.business_name,
        address=record.address,
        phone=record.phone,
        email=record.email,
        default_low_stock_threshold=record.default_low_stock_threshold,
        receipt_footer=record.receipt_footer,
        alerts_enabled=record.alerts_enabled,
        actor_id=actor_id,
    )


def _changed_fields(
    before: BusinessSettingsRecord,
    after: BusinessSettingsRecord,
    section: str,
) -> list[str]:
    candidates_by_section = {
        "business": ("business_name", "address", "phone", "email"),
        "inventory": ("default_low_stock_threshold",),
        "receipt": ("receipt_footer",),
        "alerts": ("alerts_enabled",),
    }
    return [
        field
        for field in candidates_by_section.get(section, ())
        if getattr(before, field) != getattr(after, field)
    ]


def _duplicate_payment_method() -> ApiError:
    return ApiError(
        "DUPLICATE_PAYMENT_METHOD",
        "A payment method with this name already exists.",
    )


def _last_active_payment_method() -> ApiError:
    return ApiError(
        "LAST_ACTIVE_PAYMENT_METHOD",
        "At least one payment method must stay active.",
    )
