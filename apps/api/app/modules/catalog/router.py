"""Product and category endpoints (06-api-contract.md §8, §9).

Staff may read the catalogue but never receives purchase cost, inventory value or margin.
Owner-only writes are guarded server-side; the permission list is UI metadata only.
Categories are Owner-only for reads and writes; Staff receive active names through `/meta`.
"""

from __future__ import annotations

from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, File, Query, Request, UploadFile, status

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.images import MAX_SOURCE_BYTES
from app.core.permissions import require_owner
from app.modules.catalog.dependencies import (
    CatalogServiceDep,
    CategoryServiceDep,
    ProductImageServiceDep,
)
from app.modules.catalog.models import InventorySummaryRecord, ProductRecord
from app.modules.catalog.schemas import (
    CategoryCreate,
    CategoryEnvelope,
    CategoryListEnvelope,
    CategoryUpdate,
    InventorySummary,
    ListMeta,
    OwnerInventorySummary,
    ProductCreate,
    ProductEnvelope,
    ProductItem,
    ProductListEnvelope,
    ProductUpdate,
    SkuSuggestionData,
    SkuSuggestionEnvelope,
    StaffProductEnvelope,
    StaffProductItem,
    StaffProductListEnvelope,
    category_item,
    product_item,
    staff_product_item,
)
from app.modules.identity.dependencies import CurrentUserDep

router = APIRouter(prefix="/products", tags=["catalog"])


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


def _owner_summary(summary: InventorySummaryRecord) -> OwnerInventorySummary:
    return OwnerInventorySummary(
        total_products=summary.total_products,
        in_stock=summary.in_stock,
        low_stock=summary.low_stock,
        out_of_stock=summary.out_of_stock,
        inventory_value_paise=summary.inventory_value_paise,
    )


def _staff_summary(summary: InventorySummaryRecord) -> InventorySummary:
    return InventorySummary(
        total_products=summary.total_products,
        in_stock=summary.in_stock,
        low_stock=summary.low_stock,
        out_of_stock=summary.out_of_stock,
    )


def _owner_item(record: ProductRecord, request: Request) -> ProductItem:
    return product_item(record, image_base_url=_image_base_url(request))


def _staff_item(record: ProductRecord, request: Request) -> StaffProductItem:
    return staff_product_item(record, image_base_url=_image_base_url(request))


async def _read_upload(file: UploadFile) -> bytes:
    """Read at most the source cap plus one byte, then close the spooled file."""
    data = await file.read(MAX_SOURCE_BYTES + 1)
    await file.close()
    if len(data) > MAX_SOURCE_BYTES:
        raise ApiError("IMAGE_TOO_LARGE", "The uploaded file is larger than 10 MB.")
    if not data:
        raise ApiError("INVALID_IMAGE_TYPE", "The file is empty.")
    return data


@router.get(
    "",
    response_model=ProductListEnvelope | StaffProductListEnvelope,
    summary="List products with search, filters, sort and pagination",
)
async def list_products(
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
    q: Annotated[str | None, Query(description="Name or SKU partial match")] = None,
    category: Annotated[UUID | None, Query(description="Category id")] = None,
    stock: Annotated[str, Query(description="all, in, low, out or archived")] = "all",
    sort: Annotated[str, Query(description="Allowlisted sort value")] = "name_asc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, description="10, 25, 50 or 100")] = 25,
    include_archived: Annotated[bool, Query(description="Owner only; ignored for Staff")] = False,
) -> ProductListEnvelope | StaffProductListEnvelope:
    items, total, summary = await service.list_products(
        user,
        q=q,
        category_id=category,
        stock=stock,
        sort=sort,
        page=page,
        page_size=page_size,
        include_archived=include_archived,
    )
    meta = _list_meta(page, page_size, total)

    if user.is_owner:
        return ProductListEnvelope(
            data=[_owner_item(item, request) for item in items],
            meta=meta,
            summary=_owner_summary(summary),
        )
    return StaffProductListEnvelope(
        data=[_staff_item(item, request) for item in items],
        meta=meta,
        summary=_staff_summary(summary),
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ProductEnvelope,
    summary="Create a product, optionally with opening stock",
)
async def create_product(
    payload: ProductCreate,
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
) -> ProductEnvelope:
    require_owner(user)
    record = await service.create_product(user, payload)
    return ProductEnvelope(data=_owner_item(record, request))


@router.get(
    "/sku-suggestion",
    response_model=SkuSuggestionEnvelope,
    summary="Suggest the next SKU (advisory)",
)
async def suggest_sku(user: CurrentUserDep, service: CatalogServiceDep) -> SkuSuggestionEnvelope:
    require_owner(user)
    return SkuSuggestionEnvelope(data=SkuSuggestionData(sku=await service.suggest_sku()))


@router.get(
    "/{product_id}",
    response_model=ProductEnvelope | StaffProductEnvelope,
    summary="Product detail (archived products remain reachable)",
)
async def get_product(
    product_id: UUID,
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
) -> ProductEnvelope | StaffProductEnvelope:
    record = await service.get_product(product_id)
    if user.is_owner:
        return ProductEnvelope(data=_owner_item(record, request))
    return StaffProductEnvelope(data=_staff_item(record, request))


@router.patch(
    "/{product_id}",
    response_model=ProductEnvelope,
    summary="Update editable product fields",
)
async def update_product(
    product_id: UUID,
    payload: ProductUpdate,
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
) -> ProductEnvelope:
    require_owner(user)
    record = await service.update_product(user, product_id, payload)
    return ProductEnvelope(data=_owner_item(record, request))


@router.post(
    "/{product_id}/archive",
    response_model=ProductEnvelope,
    summary="Archive a zero-stock product",
)
async def archive_product(
    product_id: UUID,
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
) -> ProductEnvelope:
    require_owner(user)
    record = await service.archive_product(user, product_id)
    return ProductEnvelope(data=_owner_item(record, request))


@router.post(
    "/{product_id}/restore",
    response_model=ProductEnvelope,
    summary="Restore an archived product",
)
async def restore_product(
    product_id: UUID,
    request: Request,
    user: CurrentUserDep,
    service: CatalogServiceDep,
) -> ProductEnvelope:
    require_owner(user)
    record = await service.restore_product(user, product_id)
    return ProductEnvelope(data=_owner_item(record, request))


@router.post(
    "/{product_id}/image",
    response_model=ProductEnvelope,
    summary="Upload or replace a product image",
)
async def upload_product_image(
    product_id: UUID,
    request: Request,
    user: CurrentUserDep,
    service: ProductImageServiceDep,
    file: Annotated[UploadFile, File(description="JPEG, PNG or WebP image")],
) -> ProductEnvelope:
    require_owner(user)
    data = await _read_upload(file)
    record = await service.upload_image(user, product_id, data)
    return ProductEnvelope(data=_owner_item(record, request))


@router.delete(
    "/{product_id}/image",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a product image",
)
async def remove_product_image(
    product_id: UUID,
    user: CurrentUserDep,
    service: ProductImageServiceDep,
) -> None:
    require_owner(user)
    await service.remove_image(user, product_id)


categories_router = APIRouter(prefix="/categories", tags=["categories"])


@categories_router.get(
    "",
    response_model=CategoryListEnvelope,
    summary="List categories with active-product counts",
)
async def list_categories(
    user: CurrentUserDep,
    service: CategoryServiceDep,
    include_inactive: Annotated[bool, Query(description="Include inactive categories")] = False,
) -> CategoryListEnvelope:
    require_owner(user)
    records = await service.list_categories(include_inactive=include_inactive)
    return CategoryListEnvelope(data=[category_item(record) for record in records])


@categories_router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=CategoryEnvelope,
    summary="Create a category",
)
async def create_category(
    payload: CategoryCreate,
    user: CurrentUserDep,
    service: CategoryServiceDep,
) -> CategoryEnvelope:
    require_owner(user)
    record = await service.create_category(user, payload)
    return CategoryEnvelope(data=category_item(record))


@categories_router.patch(
    "/{category_id}",
    response_model=CategoryEnvelope,
    summary="Rename or redescribe a category",
)
async def update_category(
    category_id: UUID,
    payload: CategoryUpdate,
    user: CurrentUserDep,
    service: CategoryServiceDep,
) -> CategoryEnvelope:
    require_owner(user)
    record = await service.update_category(user, category_id, payload)
    return CategoryEnvelope(data=category_item(record))


@categories_router.post(
    "/{category_id}/deactivate",
    response_model=CategoryEnvelope,
    summary="Deactivate a category with no active products",
)
async def deactivate_category(
    category_id: UUID,
    user: CurrentUserDep,
    service: CategoryServiceDep,
) -> CategoryEnvelope:
    require_owner(user)
    record = await service.deactivate_category(user, category_id)
    return CategoryEnvelope(data=category_item(record))


@categories_router.post(
    "/{category_id}/reactivate",
    response_model=CategoryEnvelope,
    summary="Reactivate an inactive category",
)
async def reactivate_category(
    category_id: UUID,
    user: CurrentUserDep,
    service: CategoryServiceDep,
) -> CategoryEnvelope:
    require_owner(user)
    record = await service.reactivate_category(user, category_id)
    return CategoryEnvelope(data=category_item(record))
