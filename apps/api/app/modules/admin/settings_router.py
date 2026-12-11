"""`/meta`, settings and payment-method endpoints (06-api-contract.md §6, §12).

`/meta` is authenticated for every active user and exposes only display data.
Every other route in this module is Owner-only and guarded server-side.
"""

from __future__ import annotations

from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, File, Request, UploadFile, status

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.images import MAX_SOURCE_BYTES
from app.modules.admin.dependencies import OwnerDep
from app.modules.admin.settings_dependencies import SettingsServiceDep
from app.modules.admin.settings_models import BusinessSettingsRecord, SettingsSnapshotRecord
from app.modules.admin.settings_schemas import (
    AlertsSettingsData,
    AlertsSettingsEnvelope,
    AlertsSettingsUpdate,
    BusinessSettingsData,
    BusinessSettingsEnvelope,
    BusinessSettingsUpdate,
    CategoryOptionData,
    InventorySettingsData,
    InventorySettingsEnvelope,
    InventorySettingsUpdate,
    MetaBusinessData,
    MetaData,
    MetaEnvelope,
    MetaReceiptData,
    PaymentMethodCreate,
    PaymentMethodData,
    PaymentMethodEnvelope,
    PaymentMethodListEnvelope,
    PaymentMethodOptionData,
    PaymentMethodUpdate,
    ReceiptSettingsData,
    ReceiptSettingsEnvelope,
    ReceiptSettingsUpdate,
    SettingsData,
    SettingsEnvelope,
    StorageData,
    StorageEnvelope,
)
from app.modules.identity.dependencies import CurrentUserDep

meta_router = APIRouter(tags=["meta"])
settings_router = APIRouter(prefix="/settings", tags=["settings"])
payment_methods_router = APIRouter(prefix="/payment-methods", tags=["payment-methods"])


def _app_settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def _logo_url(request: Request, logo_path: str | None) -> str | None:
    if logo_path is None:
        return None
    settings = _app_settings(request)
    base = settings.supabase_url.strip().rstrip("/")
    if not base:
        return None
    return f"{base}/storage/v1/object/public/{settings.storage_bucket}/{logo_path}"


def _business_data(
    request: Request,
    record: BusinessSettingsRecord,
) -> BusinessSettingsData:
    return BusinessSettingsData(
        business_name=record.business_name,
        address=record.address,
        phone=record.phone,
        email=record.email,
        logo_url=_logo_url(request, record.logo_path),
    )


def _settings_data(
    request: Request,
    snapshot: SettingsSnapshotRecord,
) -> SettingsData:
    business = snapshot.business
    return SettingsData(
        business=_business_data(request, business),
        inventory=InventorySettingsData(
            default_low_stock_threshold=business.default_low_stock_threshold,
        ),
        receipt=ReceiptSettingsData(receipt_footer=business.receipt_footer),
        alerts=AlertsSettingsData(alerts_enabled=business.alerts_enabled),
        payment_methods=[
            PaymentMethodData.from_record(record) for record in snapshot.payment_methods
        ],
        currency=business.currency,
        timezone=business.timezone,
    )


async def _read_upload(file: UploadFile) -> bytes:
    """Read at most the source cap plus one byte, then close the spooled file."""
    data = await file.read(MAX_SOURCE_BYTES + 1)
    await file.close()
    if len(data) > MAX_SOURCE_BYTES:
        raise ApiError("IMAGE_TOO_LARGE", "The uploaded file is larger than 10 MB.")
    if not data:
        raise ApiError("INVALID_IMAGE_TYPE", "The file is empty.")
    return data


@meta_router.get(
    "/meta",
    response_model=MetaEnvelope,
    summary="Display settings, active categories and active payment methods",
)
async def get_meta(
    request: Request,
    _: CurrentUserDep,
    service: SettingsServiceDep,
) -> MetaEnvelope:
    meta = await service.get_meta()
    settings = _app_settings(request)
    return MetaEnvelope(
        data=MetaData(
            business=MetaBusinessData(
                business_name=meta.business.business_name,
                address=meta.business.address,
                phone=meta.business.phone,
                email=meta.business.email,
                logo_url=_logo_url(request, meta.business.logo_path),
            ),
            receipt=MetaReceiptData(receipt_footer=meta.business.receipt_footer),
            timezone=meta.business.timezone,
            currency=meta.business.currency,
            default_low_stock_threshold=meta.business.default_low_stock_threshold,
            max_image_bytes=settings.max_image_bytes,
            categories=[CategoryOptionData.from_record(record) for record in meta.categories],
            payment_methods=[
                PaymentMethodOptionData.from_record(record) for record in meta.payment_methods
            ],
        )
    )


@settings_router.get(
    "",
    response_model=SettingsEnvelope,
    summary="All Owner settings",
)
async def get_settings(
    request: Request,
    _: OwnerDep,
    service: SettingsServiceDep,
) -> SettingsEnvelope:
    snapshot = await service.get_settings()
    return SettingsEnvelope(data=_settings_data(request, snapshot))


@settings_router.patch(
    "/business",
    response_model=BusinessSettingsEnvelope,
    summary="Update the business profile",
)
async def patch_business(
    payload: BusinessSettingsUpdate,
    request: Request,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> BusinessSettingsEnvelope:
    updated = await service.update_business(user, payload)
    return BusinessSettingsEnvelope(data=_business_data(request, updated))


@settings_router.post(
    "/logo",
    response_model=SettingsEnvelope,
    summary="Upload or replace the business logo",
)
async def post_logo(
    request: Request,
    user: OwnerDep,
    service: SettingsServiceDep,
    file: Annotated[UploadFile, File(description="JPEG, PNG or WebP image")],
) -> SettingsEnvelope:
    data = await _read_upload(file)
    await service.upload_logo(user, data)
    snapshot = await service.get_settings()
    return SettingsEnvelope(data=_settings_data(request, snapshot))


@settings_router.delete(
    "/logo",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove the business logo",
)
async def delete_logo(user: OwnerDep, service: SettingsServiceDep) -> None:
    await service.remove_logo(user)


@settings_router.patch(
    "/inventory",
    response_model=InventorySettingsEnvelope,
    summary="Update the default low-stock threshold",
)
async def patch_inventory(
    payload: InventorySettingsUpdate,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> InventorySettingsEnvelope:
    updated = await service.update_inventory(user, payload)
    return InventorySettingsEnvelope(
        data=InventorySettingsData(
            default_low_stock_threshold=updated.default_low_stock_threshold,
        )
    )


@settings_router.patch(
    "/receipt",
    response_model=ReceiptSettingsEnvelope,
    summary="Update the receipt footer",
)
async def patch_receipt(
    payload: ReceiptSettingsUpdate,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> ReceiptSettingsEnvelope:
    updated = await service.update_receipt(user, payload)
    return ReceiptSettingsEnvelope(data=ReceiptSettingsData(receipt_footer=updated.receipt_footer))


@settings_router.patch(
    "/alerts",
    response_model=AlertsSettingsEnvelope,
    summary="Toggle in-app low-stock alerts",
)
async def patch_alerts(
    payload: AlertsSettingsUpdate,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> AlertsSettingsEnvelope:
    updated = await service.update_alerts(user, payload)
    return AlertsSettingsEnvelope(data=AlertsSettingsData(alerts_enabled=updated.alerts_enabled))


@settings_router.get(
    "/storage",
    response_model=StorageEnvelope,
    summary="Image storage usage against the 1 GB budget",
)
async def get_storage(_: OwnerDep, service: SettingsServiceDep) -> StorageEnvelope:
    usage = await service.storage_usage()
    return StorageEnvelope(
        data=StorageData(
            used_bytes=usage.used_bytes,
            limit_bytes=usage.limit_bytes,
            used_pct=usage.used_pct,
            image_count=usage.image_count,
            warning=usage.warning,
        )
    )


@payment_methods_router.get(
    "",
    response_model=PaymentMethodListEnvelope,
    summary="List active and inactive payment methods",
)
async def list_payment_methods(
    _: OwnerDep,
    service: SettingsServiceDep,
) -> PaymentMethodListEnvelope:
    records = await service.list_payment_methods()
    return PaymentMethodListEnvelope(
        data=[PaymentMethodData.from_record(record) for record in records]
    )


@payment_methods_router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=PaymentMethodEnvelope,
    summary="Create a payment method",
)
async def create_payment_method(
    payload: PaymentMethodCreate,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> PaymentMethodEnvelope:
    record = await service.create_payment_method(user, payload)
    return PaymentMethodEnvelope(data=PaymentMethodData.from_record(record))


@payment_methods_router.patch(
    "/{payment_method_id}",
    response_model=PaymentMethodEnvelope,
    summary="Rename or reorder a payment method",
)
async def update_payment_method(
    payment_method_id: UUID,
    payload: PaymentMethodUpdate,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> PaymentMethodEnvelope:
    record = await service.update_payment_method(user, payment_method_id, payload)
    return PaymentMethodEnvelope(data=PaymentMethodData.from_record(record))


@payment_methods_router.post(
    "/{payment_method_id}/deactivate",
    response_model=PaymentMethodEnvelope,
    summary="Deactivate a payment method",
)
async def deactivate_payment_method(
    payment_method_id: UUID,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> PaymentMethodEnvelope:
    record = await service.deactivate_payment_method(user, payment_method_id)
    return PaymentMethodEnvelope(data=PaymentMethodData.from_record(record))


@payment_methods_router.post(
    "/{payment_method_id}/reactivate",
    response_model=PaymentMethodEnvelope,
    summary="Reactivate a payment method",
)
async def reactivate_payment_method(
    payment_method_id: UUID,
    user: OwnerDep,
    service: SettingsServiceDep,
) -> PaymentMethodEnvelope:
    record = await service.reactivate_payment_method(user, payment_method_id)
    return PaymentMethodEnvelope(data=PaymentMethodData.from_record(record))
