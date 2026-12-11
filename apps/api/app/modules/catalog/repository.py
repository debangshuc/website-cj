"""SQLAlchemy repository for `public.products`, `public.categories` and opening-stock
movements.

All methods participate in the caller's transaction. The service decides when to commit
so a product, its opening movement and its activity entry stay atomic.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from typing import Any, cast
from uuid import UUID

from sqlalchemy import bindparam, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.catalog.models import (
    CategoryInsert,
    CategoryRecord,
    CategoryUpdateValues,
    InventorySummaryRecord,
    ProductFilters,
    ProductInsert,
    ProductListResult,
    ProductRecord,
    ProductSort,
    ProductUpdateValues,
)

_PRODUCT_COLUMNS = """
  p.id,
  p.name,
  p.sku::text as sku,
  p.description,
  p.category_id,
  c.name::text as category_name,
  c.is_active as category_is_active,
  p.purchase_price_paise,
  p.selling_price_paise,
  p.stock_quantity,
  p.low_stock_threshold,
  p.image_path,
  p.is_active,
  p.created_at,
  p.updated_at
"""

_CATEGORY_COLUMNS = """
  c.id,
  c.name::text as name,
  c.description,
  c.is_active,
  (
    select count(*)
    from public.products p
    where p.category_id = c.id and p.is_active
  )::int as product_count,
  c.created_at,
  c.updated_at
"""

_SELECT_CATEGORY_BY_ID = text(
    f"""
    select {_CATEGORY_COLUMNS}
    from public.categories c
    where c.id = :category_id
    """
)

_SELECT_PRODUCT_BY_ID = text(
    f"""
    select {_PRODUCT_COLUMNS}
    from public.products p
    join public.categories c on c.id = p.category_id
    where p.id = :product_id
    """
)

_ORDER_BY: dict[ProductSort, str] = {
    "name_asc": "lower(p.name) asc, p.id asc",
    "name_desc": "lower(p.name) desc, p.id asc",
    "stock_asc": "p.stock_quantity asc, lower(p.name) asc, p.id asc",
    "stock_desc": "p.stock_quantity desc, lower(p.name) asc, p.id asc",
    "price_asc": "p.selling_price_paise asc, lower(p.name) asc, p.id asc",
    "price_desc": "p.selling_price_paise desc, lower(p.name) asc, p.id asc",
    "updated_desc": "p.updated_at desc, p.id asc",
}


def _like_pattern(search: str) -> str:
    """Escape LIKE wildcards so `%` and `_` are literal characters."""
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _filter_clause(filters: ProductFilters, parameters: dict[str, Any]) -> str:
    clauses: list[str] = []

    if filters.archived_only:
        clauses.append("not p.is_active")
    elif not filters.include_archived:
        clauses.append("p.is_active")

    if filters.stock == "in":
        clauses.append("p.is_active and p.stock_quantity > p.low_stock_threshold")
    elif filters.stock == "low":
        clauses.append(
            "p.is_active and p.stock_quantity > 0 and p.stock_quantity <= p.low_stock_threshold"
        )
    elif filters.stock == "out":
        clauses.append("p.is_active and p.stock_quantity = 0")
    elif filters.stock == "archived":
        clauses.append("not p.is_active")

    if filters.search is not None:
        clauses.append(
            "(p.name ilike :pattern escape '\\' or p.sku::text ilike :pattern escape '\\')"
        )
        parameters["pattern"] = _like_pattern(filters.search)

    if filters.category_id is not None:
        clauses.append("p.category_id = :category_id")
        parameters["category_id"] = filters.category_id

    return " and ".join(clauses) if clauses else "true"


def _to_record(row: Any) -> ProductRecord:
    return ProductRecord(
        id=row.id,
        name=str(row.name),
        sku=str(row.sku),
        description=str(row.description) if row.description is not None else None,
        category_id=row.category_id,
        category_name=str(row.category_name),
        category_is_active=bool(row.category_is_active),
        purchase_price_paise=int(row.purchase_price_paise),
        selling_price_paise=int(row.selling_price_paise),
        stock_quantity=int(row.stock_quantity),
        low_stock_threshold=int(row.low_stock_threshold),
        image_path=str(row.image_path) if row.image_path is not None else None,
        is_active=bool(row.is_active),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _is_duplicate_sku(exc: IntegrityError) -> bool:
    constraint = getattr(exc.orig, "constraint_name", None)
    if constraint == "products_sku_key":
        return True
    return "products_sku_key" in str(exc.orig)


def _is_duplicate_category(exc: IntegrityError) -> bool:
    constraint = getattr(exc.orig, "constraint_name", None)
    if constraint == "categories_name_key":
        return True
    return "categories_name_key" in str(exc.orig)


class SqlProductRepository:
    """Read and write products for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_products(self, filters: ProductFilters) -> ProductListResult:
        parameters: dict[str, Any] = {}
        where = _filter_clause(filters, parameters)

        total_result = await self._session.execute(
            text(f"select count(*) from public.products p where {where}"),
            parameters,
        )
        total = int(total_result.scalar_one())

        parameters["limit"] = filters.page_size
        parameters["offset"] = (filters.page - 1) * filters.page_size
        order_by = _ORDER_BY[filters.sort]
        rows = await self._session.execute(
            text(
                f"""
                select {_PRODUCT_COLUMNS}
                from public.products p
                join public.categories c on c.id = p.category_id
                where {where}
                order by {order_by}
                limit :limit offset :offset
                """
            ),
            parameters,
        )
        items = [_to_record(row) for row in rows.mappings().all()]
        summary = await self.summary()
        return ProductListResult(items=items, total=total, summary=summary)

    async def iter_for_export(
        self,
        filters: ProductFilters,
    ) -> AsyncIterator[ProductRecord]:
        """Stream every product matching the list filters; pagination is ignored."""
        parameters: dict[str, Any] = {}
        where = _filter_clause(filters, parameters)
        order_by = _ORDER_BY[filters.sort]
        result = await self._session.stream(
            text(
                f"""
                select {_PRODUCT_COLUMNS}
                from public.products p
                join public.categories c on c.id = p.category_id
                where {where}
                order by {order_by}
                """
            ),
            parameters,
        )
        try:
            async for row in result.mappings():
                yield _to_record(row)
        finally:
            await result.close()

    async def summary(self) -> InventorySummaryRecord:
        result = await self._session.execute(
            text(
                """
                select
                  count(*) filter (where p.is_active)::int as total_products,
                  count(*) filter (
                    where p.is_active and p.stock_quantity > p.low_stock_threshold
                  )::int as in_stock,
                  count(*) filter (
                    where p.is_active
                      and p.stock_quantity > 0
                      and p.stock_quantity <= p.low_stock_threshold
                  )::int as low_stock,
                  count(*) filter (
                    where p.is_active and p.stock_quantity = 0
                  )::int as out_of_stock,
                  coalesce(
                    sum(p.stock_quantity * p.purchase_price_paise)
                      filter (where p.is_active),
                    0
                  )::bigint as inventory_value_paise
                from public.products p
                """
            )
        )
        row = result.mappings().one()
        return InventorySummaryRecord(
            total_products=int(row.total_products),
            in_stock=int(row.in_stock),
            low_stock=int(row.low_stock),
            out_of_stock=int(row.out_of_stock),
            inventory_value_paise=int(row.inventory_value_paise),
        )

    async def get_by_id(self, product_id: UUID) -> ProductRecord | None:
        result = await self._session.execute(
            _SELECT_PRODUCT_BY_ID,
            {"product_id": product_id},
        )
        row = result.mappings().one_or_none()
        return _to_record(row) if row is not None else None

    async def sku_exists(self, sku: str) -> bool:
        result = await self._session.execute(
            text("select exists (select 1 from public.products where sku = :sku)"),
            {"sku": sku},
        )
        return bool(result.scalar_one())

    async def sku_exists_for_other(self, sku: str, product_id: UUID) -> bool:
        result = await self._session.execute(
            text(
                """
                select exists (
                  select 1 from public.products
                  where sku = :sku and id <> :product_id
                )
                """
            ),
            {"sku": sku, "product_id": product_id},
        )
        return bool(result.scalar_one())

    async def category_exists(self, category_id: UUID) -> bool:
        result = await self._session.execute(
            text("select exists (select 1 from public.categories where id = :category_id)"),
            {"category_id": category_id},
        )
        return bool(result.scalar_one())

    async def default_low_stock_threshold(self) -> int | None:
        result = await self._session.execute(
            text("select default_low_stock_threshold from public.business_settings where id = 1")
        )
        value = result.scalar_one_or_none()
        return int(value) if value is not None else None

    async def next_sku(self) -> str:
        result = await self._session.execute(
            text("select 'SKU-' || lpad(nextval('public.sku_seq')::text, 6, '0')")
        )
        return str(result.scalar_one())

    async def insert_product(self, values: ProductInsert) -> ProductRecord | None:
        result = await self._session.execute(
            text(
                """
                insert into public.products (
                  name,
                  sku,
                  description,
                  category_id,
                  purchase_price_paise,
                  selling_price_paise,
                  stock_quantity,
                  low_stock_threshold,
                  created_by,
                  updated_by
                )
                values (
                  :name,
                  :sku,
                  :description,
                  :category_id,
                  :purchase_price_paise,
                  :selling_price_paise,
                  :stock_quantity,
                  :low_stock_threshold,
                  :actor_id,
                  :actor_id
                )
                on conflict (sku) do nothing
                returning id
                """
            ),
            {
                "name": values.name,
                "sku": values.sku,
                "description": values.description,
                "category_id": values.category_id,
                "purchase_price_paise": values.purchase_price_paise,
                "selling_price_paise": values.selling_price_paise,
                "stock_quantity": values.stock_quantity,
                "low_stock_threshold": values.low_stock_threshold,
                "actor_id": values.actor_id,
            },
        )
        product_id = result.scalar_one_or_none()
        if product_id is None:
            return None
        return await self.get_by_id(cast(UUID, product_id))

    async def update_product(
        self,
        product_id: UUID,
        values: ProductUpdateValues,
    ) -> ProductRecord | None:
        parameters: dict[str, Any] = {
            "product_id": product_id,
            "name": values.name,
            "sku": values.sku,
            "description": values.description,
            "category_id": values.category_id,
            "purchase_price_paise": values.purchase_price_paise,
            "selling_price_paise": values.selling_price_paise,
            "low_stock_threshold": values.low_stock_threshold,
            "expected_updated_at": values.expected_updated_at,
            "actor_id": values.actor_id,
        }
        try:
            # Savepoint so a unique-violation race can be mapped to DUPLICATE_SKU
            # without poisoning the caller's transaction.
            async with self._session.begin_nested():
                result = await self._session.execute(
                    text(
                        """
                        update public.products
                           set name = :name,
                               sku = :sku,
                               description = :description,
                               category_id = :category_id,
                               purchase_price_paise = :purchase_price_paise,
                               selling_price_paise = :selling_price_paise,
                               low_stock_threshold = :low_stock_threshold,
                               updated_by = :actor_id
                         where id = :product_id
                           and updated_at = :expected_updated_at
                        returning id
                        """
                    ),
                    parameters,
                )
        except IntegrityError as exc:
            if _is_duplicate_sku(exc):
                return None
            raise

        if result.scalar_one_or_none() is None:
            return None
        return await self.get_by_id(product_id)

    async def set_active(
        self,
        product_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_zero_stock: bool = False,
    ) -> ProductRecord | None:
        result = await self._session.execute(
            text(
                """
                update public.products
                   set is_active = :is_active,
                       updated_by = :actor_id
                 where id = :product_id
                   and is_active = :expected_active
                   and (not :require_zero_stock or stock_quantity = 0)
                returning id
                """
            ),
            {
                "product_id": product_id,
                "is_active": is_active,
                "actor_id": actor_id,
                "expected_active": expected_active,
                "require_zero_stock": require_zero_stock,
            },
        )
        if result.scalar_one_or_none() is None:
            return None
        return await self.get_by_id(product_id)

    async def insert_opening_stock_movement(
        self,
        *,
        product_id: UUID,
        quantity: int,
        balance_after: int,
        unit_cost_paise: int,
        note: str | None,
        actor_id: UUID,
        actor_name: str,
    ) -> None:
        await self._session.execute(
            text(
                """
                insert into public.inventory_movements (
                  product_id,
                  movement_type,
                  quantity_delta,
                  balance_after,
                  unit_cost_paise,
                  reason,
                  note,
                  sale_id,
                  created_by,
                  created_by_name
                )
                values (
                  :product_id,
                  'stock_in',
                  :quantity,
                  :balance_after,
                  :unit_cost_paise,
                  null,
                  :note,
                  null,
                  :actor_id,
                  :actor_name
                )
                """
            ),
            {
                "product_id": product_id,
                "quantity": quantity,
                "balance_after": balance_after,
                "unit_cost_paise": unit_cost_paise,
                "note": note,
                "actor_id": actor_id,
                "actor_name": actor_name,
            },
        )

    async def set_image_path(
        self,
        product_id: UUID,
        image_path: str | None,
        *,
        actor_id: UUID,
    ) -> ProductRecord | None:
        result = await self._session.execute(
            text(
                """
                update public.products
                   set image_path = :image_path,
                       updated_by = :actor_id
                 where id = :product_id
                returning id
                """
            ),
            {
                "product_id": product_id,
                "image_path": image_path,
                "actor_id": actor_id,
            },
        )
        if result.scalar_one_or_none() is None:
            return None
        return await self.get_by_id(product_id)

    async def lock_by_ids(self, product_ids: Sequence[UUID]) -> list[ProductRecord]:
        """Lock products in ascending id order for a stock mutation."""
        if not product_ids:
            return []
        statement = text(
            f"""
            select {_PRODUCT_COLUMNS}
            from public.products p
            join public.categories c on c.id = p.category_id
            where p.id in :product_ids
            order by p.id
            for update of p
            """
        ).bindparams(bindparam("product_ids", expanding=True))
        result = await self._session.execute(
            statement,
            {"product_ids": list(product_ids)},
        )
        return [_to_record(row) for row in result.mappings().all()]


def _to_category(row: Any) -> CategoryRecord:
    return CategoryRecord(
        id=row.id,
        name=str(row.name),
        description=str(row.description) if row.description is not None else None,
        is_active=bool(row.is_active),
        product_count=int(row.product_count),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class SqlCategoryRepository:
    """Read and write the flat category list for the authenticated API."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_categories(self, *, include_inactive: bool) -> list[CategoryRecord]:
        result = await self._session.execute(
            text(
                f"""
                select {_CATEGORY_COLUMNS}
                from public.categories c
                where :include_inactive or c.is_active
                order by lower(c.name) asc, c.id asc
                """
            ),
            {"include_inactive": include_inactive},
        )
        return [_to_category(row) for row in result.mappings().all()]

    async def get_by_id(self, category_id: UUID) -> CategoryRecord | None:
        result = await self._session.execute(
            _SELECT_CATEGORY_BY_ID,
            {"category_id": category_id},
        )
        row = result.mappings().one_or_none()
        return _to_category(row) if row is not None else None

    async def name_exists(self, name: str, *, exclude_id: UUID | None = None) -> bool:
        # `categories.name` is citext, but a bound text parameter would make `=`
        # case-sensitive, so compare explicitly.
        # Zero UUID avoids an untyped NULL parameter; no real row uses it.
        result = await self._session.execute(
            text(
                """
                select exists (
                  select 1 from public.categories
                  where lower(name::text) = lower(:name) and id <> :exclude_id
                )
                """
            ),
            {"name": name, "exclude_id": exclude_id or UUID(int=0)},
        )
        return bool(result.scalar_one())

    async def insert_category(self, values: CategoryInsert) -> CategoryRecord | None:
        result = await self._session.execute(
            text(
                """
                insert into public.categories (name, description, created_by, updated_by)
                values (:name, :description, :actor_id, :actor_id)
                on conflict (name) do nothing
                returning id
                """
            ),
            {
                "name": values.name,
                "description": values.description,
                "actor_id": values.actor_id,
            },
        )
        category_id = result.scalar_one_or_none()
        if category_id is None:
            return None
        return await self.get_by_id(cast(UUID, category_id))

    async def update_category(
        self,
        category_id: UUID,
        values: CategoryUpdateValues,
    ) -> CategoryRecord | None:
        try:
            # Savepoint so a unique-violation race maps to DUPLICATE_CATEGORY without
            # poisoning the caller's transaction.
            async with self._session.begin_nested():
                result = await self._session.execute(
                    text(
                        """
                        update public.categories
                           set name = :name,
                               description = :description,
                               updated_by = :actor_id
                         where id = :category_id
                        returning id
                        """
                    ),
                    {
                        "category_id": category_id,
                        "name": values.name,
                        "description": values.description,
                        "actor_id": values.actor_id,
                    },
                )
        except IntegrityError as exc:
            if _is_duplicate_category(exc):
                return None
            raise

        if result.scalar_one_or_none() is None:
            return None
        return await self.get_by_id(category_id)

    async def set_active(
        self,
        category_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_no_active_products: bool = False,
    ) -> CategoryRecord | None:
        result = await self._session.execute(
            text(
                """
                update public.categories c
                   set is_active = :is_active,
                       updated_by = :actor_id
                 where c.id = :category_id
                   and c.is_active = :expected_active
                   and (
                     not :require_no_active_products
                     or not exists (
                       select 1
                       from public.products p
                       where p.category_id = c.id and p.is_active
                     )
                   )
                returning c.id
                """
            ),
            {
                "category_id": category_id,
                "is_active": is_active,
                "actor_id": actor_id,
                "expected_active": expected_active,
                "require_no_active_products": require_no_active_products,
            },
        )
        if result.scalar_one_or_none() is None:
            return None
        return await self.get_by_id(category_id)
