"""Catalogue service: validation, role-aware filters, writes and audit entries.

A product create is one transaction: the row, its opening `stock_in` movement and the
`product.created` activity entry commit together. Reads use the repository snapshot and
never commit.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from typing import cast
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.errors import ApiError
from app.modules.catalog.models import (
    DEFAULT_LOW_STOCK_THRESHOLD,
    CategoryInsert,
    CategoryRecord,
    CategoryRepository,
    CategoryUpdateValues,
    InventorySummaryRecord,
    ProductFilters,
    ProductInsert,
    ProductRecord,
    ProductRepository,
    ProductSort,
    ProductUpdateValues,
    StockFilter,
)
from app.modules.catalog.repository import SqlProductRepository
from app.modules.catalog.schemas import (
    MAX_SEARCH_LENGTH,
    CategoryCreate,
    CategoryUpdate,
    ProductCreate,
    ProductUpdate,
)

_VALID_STOCK_FILTERS = frozenset({"all", "in", "low", "out", "archived"})
_VALID_PAGE_SIZES = frozenset({10, 25, 50, 100})
_VALID_SORTS: frozenset[str] = frozenset(
    {
        "name_asc",
        "name_desc",
        "stock_asc",
        "stock_desc",
        "price_asc",
        "price_desc",
        "updated_desc",
    }
)
_AUTO_SKU_ATTEMPTS = 100


class CatalogService:
    """Application service for the product catalogue."""

    def __init__(
        self,
        repository: ProductRepository,
        session: AsyncSession,
        *,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._repository = repository
        self._session = session
        self._activity = activity or SqlActivityWriter(session)

    @asynccontextmanager
    async def _mutation(self) -> AsyncIterator[None]:
        """Commit a unit of work, roll back on any failure, then re-raise."""
        try:
            yield
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def list_products(
        self,
        user: CurrentUser,
        *,
        q: str | None,
        category_id: UUID | None,
        stock: str,
        sort: str,
        page: int,
        page_size: int,
        include_archived: bool,
    ) -> tuple[list[ProductRecord], int, InventorySummaryRecord]:
        filters = build_product_filters(
            user,
            q=q,
            category_id=category_id,
            stock=stock,
            sort=sort,
            page=page,
            page_size=page_size,
            include_archived=include_archived,
        )
        result = await self._repository.list_products(filters)
        return result.items, result.total, result.summary

    async def get_product(self, product_id: UUID) -> ProductRecord:
        record = await self._repository.get_by_id(product_id)
        if record is None:
            raise ApiError("NOT_FOUND", "Product not found.")
        return record

    async def create_product(self, user: CurrentUser, payload: ProductCreate) -> ProductRecord:
        threshold = payload.low_stock_threshold
        if threshold is None:
            default = await self._repository.default_low_stock_threshold()
            threshold = default if default is not None else DEFAULT_LOW_STOCK_THRESHOLD

        if not await self._repository.category_exists(payload.category_id):
            raise ApiError("VALIDATION_ERROR", "Choose a category.")

        async with self._mutation():
            record = await self._insert_with_sku(user, payload, threshold)
            if payload.opening_stock > 0:
                await self._repository.insert_opening_stock_movement(
                    product_id=record.id,
                    quantity=payload.opening_stock,
                    balance_after=payload.opening_stock,
                    unit_cost_paise=payload.purchase_price_paise,
                    note=payload.opening_note,
                    actor_id=user.id,
                    actor_name=user.full_name,
                )
            summary = f"Created product {record.name} ({record.sku})"
            if payload.opening_stock > 0:
                summary = f"{summary} with opening stock {payload.opening_stock}"
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.created",
                    entity_type="product",
                    entity_id=record.id,
                    summary=summary,
                    metadata={
                        "sku": record.sku,
                        "opening_stock": payload.opening_stock,
                    },
                )
            )
        return record

    async def _insert_with_sku(
        self,
        user: CurrentUser,
        payload: ProductCreate,
        threshold: int,
    ) -> ProductRecord:
        if payload.sku is None:
            for _ in range(_AUTO_SKU_ATTEMPTS):
                candidate = await self._repository.next_sku()
                record = await self._repository.insert_product(
                    _insert_values(user, payload, sku=candidate, threshold=threshold)
                )
                if record is not None:
                    return record
            raise ApiError("INTERNAL_ERROR", "Could not allocate a unique SKU.")

        if await self._repository.sku_exists(payload.sku):
            raise ApiError("DUPLICATE_SKU", "This SKU is already used by another product.")
        record = await self._repository.insert_product(
            _insert_values(user, payload, sku=payload.sku, threshold=threshold)
        )
        if record is None:
            raise ApiError("DUPLICATE_SKU", "This SKU is already used by another product.")
        return record

    async def update_product(
        self,
        user: CurrentUser,
        product_id: UUID,
        payload: ProductUpdate,
    ) -> ProductRecord:
        record = await self.get_product(product_id)
        if record.updated_at != payload.expected_updated_at:
            raise ApiError(
                "PRODUCT_MODIFIED",
                "This product changed since you opened it. Reload and try again.",
            )

        fields = payload.model_fields_set
        name = payload.name if "name" in fields and payload.name is not None else record.name
        sku = payload.sku if "sku" in fields and payload.sku is not None else record.sku
        description = payload.description if "description" in fields else record.description
        category_id = (
            payload.category_id
            if "category_id" in fields and payload.category_id is not None
            else record.category_id
        )
        purchase_price = (
            payload.purchase_price_paise
            if "purchase_price_paise" in fields and payload.purchase_price_paise is not None
            else record.purchase_price_paise
        )
        selling_price = (
            payload.selling_price_paise
            if "selling_price_paise" in fields and payload.selling_price_paise is not None
            else record.selling_price_paise
        )
        low_stock_threshold = (
            payload.low_stock_threshold
            if "low_stock_threshold" in fields and payload.low_stock_threshold is not None
            else record.low_stock_threshold
        )

        if sku != record.sku and await self._repository.sku_exists_for_other(sku, product_id):
            raise ApiError("DUPLICATE_SKU", "This SKU is already used by another product.")
        if category_id != record.category_id and not await self._repository.category_exists(
            category_id
        ):
            raise ApiError("VALIDATION_ERROR", "Choose a category.")

        values = ProductUpdateValues(
            name=name,
            sku=sku,
            description=description,
            category_id=category_id,
            purchase_price_paise=purchase_price,
            selling_price_paise=selling_price,
            low_stock_threshold=low_stock_threshold,
            expected_updated_at=payload.expected_updated_at,
            actor_id=user.id,
        )

        async with self._mutation():
            updated = await self._repository.update_product(product_id, values)
            if updated is None:
                if await self._repository.sku_exists_for_other(values.sku, product_id):
                    raise ApiError(
                        "DUPLICATE_SKU",
                        "This SKU is already used by another product.",
                    )
                raise ApiError(
                    "PRODUCT_MODIFIED",
                    "This product changed since you opened it. Reload and try again.",
                )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.updated",
                    entity_type="product",
                    entity_id=updated.id,
                    summary=f"Updated product {updated.name} ({updated.sku})",
                    metadata={
                        "sku": updated.sku,
                        "changed_fields": _changed_fields(record, updated),
                    },
                )
            )
        return updated

    async def archive_product(self, user: CurrentUser, product_id: UUID) -> ProductRecord:
        record = await self.get_product(product_id)
        if not record.is_active:
            raise ApiError("PRODUCT_ARCHIVED", "This product is already archived.")
        if record.stock_quantity > 0:
            raise ApiError(
                "PRODUCT_HAS_STOCK",
                "Set stock to zero before archiving this product.",
            )

        async with self._mutation():
            archived = await self._repository.set_active(
                product_id,
                is_active=False,
                actor_id=user.id,
                expected_active=True,
                require_zero_stock=True,
            )
            if archived is None:
                current = await self._repository.get_by_id(product_id)
                if current is None:
                    raise ApiError("NOT_FOUND", "Product not found.")
                if not current.is_active:
                    raise ApiError("PRODUCT_ARCHIVED", "This product is already archived.")
                if current.stock_quantity > 0:
                    raise ApiError(
                        "PRODUCT_HAS_STOCK",
                        "Set stock to zero before archiving this product.",
                    )
                raise ApiError(
                    "PRODUCT_MODIFIED",
                    "This product changed since you opened it. Reload and try again.",
                )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.archived",
                    entity_type="product",
                    entity_id=archived.id,
                    summary=f"Archived product {archived.name} ({archived.sku})",
                    metadata={"sku": archived.sku},
                )
            )
        return archived

    async def restore_product(self, user: CurrentUser, product_id: UUID) -> ProductRecord:
        record = await self.get_product(product_id)
        if record.is_active:
            # Restoring an active product is a harmless no-op; do not write a false
            # activity entry for a change that did not happen.
            return record

        async with self._mutation():
            restored = await self._repository.set_active(
                product_id,
                is_active=True,
                actor_id=user.id,
                expected_active=False,
            )
            if restored is None:
                current = await self._repository.get_by_id(product_id)
                if current is None:
                    raise ApiError("NOT_FOUND", "Product not found.")
                if current.is_active:
                    return current
                raise ApiError(
                    "PRODUCT_MODIFIED",
                    "This product changed since you opened it. Reload and try again.",
                )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="product.restored",
                    entity_type="product",
                    entity_id=restored.id,
                    summary=f"Restored product {restored.name} ({restored.sku})",
                    metadata={"sku": restored.sku},
                )
            )
        return restored

    async def suggest_sku(self) -> str:
        return await self._repository.next_sku()


def build_product_filters(
    user: CurrentUser,
    *,
    q: str | None,
    category_id: UUID | None,
    stock: str,
    sort: str,
    page: int,
    page_size: int,
    include_archived: bool,
) -> ProductFilters:
    search = q.strip() if q is not None else None
    if search == "":
        search = None
    if search is not None and len(search) > MAX_SEARCH_LENGTH:
        raise ApiError("VALIDATION_ERROR", "Search is too long.")

    if page_size not in _VALID_PAGE_SIZES:
        raise ApiError("VALIDATION_ERROR", "Choose a page size of 10, 25, 50 or 100.")

    normalized_stock = stock.strip().lower()
    if normalized_stock not in _VALID_STOCK_FILTERS:
        raise ApiError("INVALID_FILTER", "Unsupported stock filter.")

    if sort not in _VALID_SORTS:
        raise ApiError("INVALID_SORT", "Unsupported sort value.")

    archived_only = False
    stock_filter: StockFilter | None
    if normalized_stock == "all":
        stock_filter = None
    elif normalized_stock == "archived":
        if not user.is_owner:
            raise ApiError("INVALID_FILTER", "The archived filter is only available to the Owner.")
        stock_filter = "archived"
        archived_only = True
    else:
        stock_filter = cast(StockFilter, normalized_stock)

    return ProductFilters(
        search=search,
        category_id=category_id,
        stock=stock_filter,
        include_archived=include_archived and user.is_owner,
        archived_only=archived_only,
        sort=cast(ProductSort, sort),
        page=page,
        page_size=page_size,
    )


def _insert_values(
    user: CurrentUser,
    payload: ProductCreate,
    *,
    sku: str,
    threshold: int,
) -> ProductInsert:
    return ProductInsert(
        name=payload.name,
        sku=sku,
        description=payload.description,
        category_id=payload.category_id,
        purchase_price_paise=payload.purchase_price_paise,
        selling_price_paise=payload.selling_price_paise,
        stock_quantity=payload.opening_stock,
        low_stock_threshold=threshold,
        actor_id=user.id,
    )


def _changed_fields(before: ProductRecord, after: ProductRecord) -> list[str]:
    candidates = (
        "name",
        "sku",
        "description",
        "category_id",
        "purchase_price_paise",
        "selling_price_paise",
        "low_stock_threshold",
    )
    return [field for field in candidates if getattr(before, field) != getattr(after, field)]


async def lock_products(
    session: AsyncSession,
    product_ids: Sequence[UUID],
) -> list[ProductRecord]:
    """Lock products in ascending id order for sales/inventory transactions.

    Sales and stock tickets use this instead of reaching into the repository. It is a
    no-op for an empty list.
    """
    return await SqlProductRepository(session).lock_by_ids(product_ids)


class CategoryService:
    """Application service for the flat category list (09-business-rules.md section 6)."""

    def __init__(
        self,
        repository: CategoryRepository,
        session: AsyncSession,
        *,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._repository = repository
        self._session = session
        self._activity = activity or SqlActivityWriter(session)

    @asynccontextmanager
    async def _mutation(self) -> AsyncIterator[None]:
        """Commit a unit of work, roll back on any failure, then re-raise."""
        try:
            yield
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def list_categories(self, *, include_inactive: bool) -> list[CategoryRecord]:
        return await self._repository.list_categories(include_inactive=include_inactive)

    async def get_category(self, category_id: UUID) -> CategoryRecord:
        record = await self._repository.get_by_id(category_id)
        if record is None:
            raise ApiError("NOT_FOUND", "Category not found.")
        return record

    async def create_category(self, user: CurrentUser, payload: CategoryCreate) -> CategoryRecord:
        if await self._repository.name_exists(payload.name):
            raise ApiError(
                "DUPLICATE_CATEGORY",
                "A category with this name already exists.",
            )

        async with self._mutation():
            record = await self._repository.insert_category(
                CategoryInsert(
                    name=payload.name,
                    description=payload.description,
                    actor_id=user.id,
                )
            )
            if record is None:
                raise ApiError(
                    "DUPLICATE_CATEGORY",
                    "A category with this name already exists.",
                )
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="category.created",
                    entity_type="category",
                    entity_id=record.id,
                    summary=f"Created category {record.name}",
                    metadata={"name": record.name},
                )
            )
        return record

    async def update_category(
        self,
        user: CurrentUser,
        category_id: UUID,
        payload: CategoryUpdate,
    ) -> CategoryRecord:
        record = await self.get_category(category_id)
        fields = payload.model_fields_set
        name = payload.name if "name" in fields and payload.name is not None else record.name
        description = payload.description if "description" in fields else record.description

        if name != record.name and await self._repository.name_exists(
            name,
            exclude_id=category_id,
        ):
            raise ApiError(
                "DUPLICATE_CATEGORY",
                "A category with this name already exists.",
            )

        async with self._mutation():
            updated = await self._repository.update_category(
                category_id,
                CategoryUpdateValues(
                    name=name,
                    description=description,
                    actor_id=user.id,
                ),
            )
            if updated is None:
                if await self._repository.name_exists(name, exclude_id=category_id):
                    raise ApiError(
                        "DUPLICATE_CATEGORY",
                        "A category with this name already exists.",
                    )
                raise ApiError("NOT_FOUND", "Category not found.")
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="category.updated",
                    entity_type="category",
                    entity_id=updated.id,
                    summary=f"Updated category {updated.name}",
                    metadata={
                        "name": updated.name,
                        "changed_fields": _category_changed_fields(record, updated),
                    },
                )
            )
        return updated

    async def deactivate_category(self, user: CurrentUser, category_id: UUID) -> CategoryRecord:
        record = await self.get_category(category_id)
        if not record.is_active:
            return record
        if record.product_count > 0:
            raise _category_in_use(record.product_count)

        async with self._mutation():
            deactivated = await self._repository.set_active(
                category_id,
                is_active=False,
                actor_id=user.id,
                expected_active=True,
                require_no_active_products=True,
            )
            if deactivated is None:
                current = await self._repository.get_by_id(category_id)
                if current is None:
                    raise ApiError("NOT_FOUND", "Category not found.")
                if not current.is_active:
                    return current
                # The conditional update fails only when an active product appeared
                # between the read and the write.
                raise _category_in_use(current.product_count)
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="category.deactivated",
                    entity_type="category",
                    entity_id=deactivated.id,
                    summary=f"Deactivated category {deactivated.name}",
                    metadata={"name": deactivated.name},
                )
            )
        return deactivated

    async def reactivate_category(self, user: CurrentUser, category_id: UUID) -> CategoryRecord:
        record = await self.get_category(category_id)
        if record.is_active:
            return record

        async with self._mutation():
            reactivated = await self._repository.set_active(
                category_id,
                is_active=True,
                actor_id=user.id,
                expected_active=False,
            )
            if reactivated is None:
                current = await self._repository.get_by_id(category_id)
                if current is None:
                    raise ApiError("NOT_FOUND", "Category not found.")
                if current.is_active:
                    return current
                raise ApiError("NOT_FOUND", "Category not found.")
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="category.reactivated",
                    entity_type="category",
                    entity_id=reactivated.id,
                    summary=f"Reactivated category {reactivated.name}",
                    metadata={"name": reactivated.name},
                )
            )
        return reactivated


def _category_in_use(product_count: int) -> ApiError:
    return ApiError(
        "CATEGORY_IN_USE",
        "This category has active products. Move them to another category first.",
        details={"product_count": product_count},
    )


def _category_changed_fields(before: CategoryRecord, after: CategoryRecord) -> list[str]:
    return [
        field
        for field in ("name", "description")
        if getattr(before, field) != getattr(after, field)
    ]
