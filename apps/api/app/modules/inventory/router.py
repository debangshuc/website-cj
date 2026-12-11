"""Stock-in, adjustment and movement-history endpoints (06-api-contract.md §8).

Stock-in is Owner-only; adjustments are Owner + Staff; history is readable by both, but
Staff responses omit `unit_cost_paise` entirely. The router guards roles server-side.
"""

from __future__ import annotations

from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Query, Request

from app.core.config import Settings
from app.core.permissions import require_owner
from app.modules.catalog.schemas import ListMeta, product_item, staff_product_item
from app.modules.identity.dependencies import CurrentUserDep
from app.modules.inventory.dependencies import InventoryServiceDep
from app.modules.inventory.schemas import (
    AdjustmentRequest,
    AdjustmentResponse,
    MovementListEnvelope,
    StaffAdjustmentResponse,
    StaffMovementListEnvelope,
    StockInRequest,
    StockInResponse,
    movement_item,
    staff_movement_item,
)

router = APIRouter(prefix="/products", tags=["inventory"])


def _settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def _image_base_url(request: Request) -> str | None:
    settings = _settings(request)
    base = settings.supabase_url.strip().rstrip("/")
    if not base:
        return None
    return f"{base}/storage/v1/object/public/{settings.storage_bucket}"


def _list_meta(page: int, page_size: int, total: int) -> ListMeta:
    total_pages = (total + page_size - 1) // page_size if total else 0
    return ListMeta(page=page, page_size=page_size, total=total, total_pages=total_pages)


@router.post(
    "/{product_id}/stock-in",
    response_model=StockInResponse,
    summary="Receive stock and update the purchase price (Owner only)",
)
async def stock_in(
    product_id: UUID,
    payload: StockInRequest,
    request: Request,
    user: CurrentUserDep,
    service: InventoryServiceDep,
) -> StockInResponse:
    require_owner(user)
    product, movement = await service.stock_in(user, product_id, payload)
    return StockInResponse(
        product=product_item(product, image_base_url=_image_base_url(request)),
        movement=movement_item(movement),
    )


@router.post(
    "/{product_id}/adjustments",
    response_model=AdjustmentResponse | StaffAdjustmentResponse,
    summary="Adjust stock with a reason (Owner and Staff)",
)
async def adjust_stock(
    product_id: UUID,
    payload: AdjustmentRequest,
    request: Request,
    user: CurrentUserDep,
    service: InventoryServiceDep,
) -> AdjustmentResponse | StaffAdjustmentResponse:
    product, movement = await service.adjust(user, product_id, payload)
    if user.is_owner:
        return AdjustmentResponse(
            product=product_item(product, image_base_url=_image_base_url(request)),
            movement=movement_item(movement),
        )
    return StaffAdjustmentResponse(
        product=staff_product_item(product, image_base_url=_image_base_url(request)),
        movement=staff_movement_item(movement),
    )


@router.get(
    "/{product_id}/movements",
    response_model=MovementListEnvelope | StaffMovementListEnvelope,
    summary="Movement history, newest first, paginated",
)
async def list_movements(
    product_id: UUID,
    user: CurrentUserDep,
    service: InventoryServiceDep,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, description="10, 25, 50 or 100")] = 25,
) -> MovementListEnvelope | StaffMovementListEnvelope:
    items, total = await service.list_movements(product_id, page=page, page_size=page_size)
    meta = _list_meta(page, page_size, total)
    if user.is_owner:
        return MovementListEnvelope(
            data=[movement_item(item) for item in items],
            meta=meta,
        )
    return StaffMovementListEnvelope(
        data=[staff_movement_item(item) for item in items],
        meta=meta,
    )
