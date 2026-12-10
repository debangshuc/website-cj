"""In-memory category repository for BE-CAT-01 API tests.

The fake mirrors the repository contract: case-insensitive name checks and an atomic
deactivation guard. SQL behaviour against PostgreSQL is covered by
`tests/test_categories_db.py`.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from app.modules.catalog.models import (
    CategoryInsert,
    CategoryRecord,
    CategoryUpdateValues,
)

APPAREL_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1")
ACCESSORIES_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2")
STATIONERY_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3")
HOME_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4")
INACTIVE_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5")

BASE_TIME = datetime(2026, 12, 11, 9, 0, tzinfo=UTC)

NAMES: dict[UUID, str] = {
    APPAREL_ID: "Apparel",
    ACCESSORIES_ID: "Accessories",
    STATIONERY_ID: "Stationery",
    HOME_ID: "Home",
    INACTIVE_ID: "Vintage",
}


def make_category(
    *,
    name: str,
    description: str | None = None,
    is_active: bool = True,
    product_count: int = 0,
    category_id: UUID | None = None,
    updated_at: datetime | None = None,
) -> CategoryRecord:
    return CategoryRecord(
        id=category_id or uuid4(),
        name=name,
        description=description,
        is_active=is_active,
        product_count=product_count,
        created_at=BASE_TIME,
        updated_at=updated_at or BASE_TIME,
    )


class FakeCategoryRepository:
    def __init__(self, *categories: CategoryRecord) -> None:
        self.categories: dict[UUID, CategoryRecord] = {
            category.id: category for category in categories
        }
        self._clock = 0

    def _next_timestamp(self) -> datetime:
        self._clock += 1
        return BASE_TIME + timedelta(minutes=self._clock)

    def set_product_count(self, category_id: UUID, count: int) -> None:
        self.categories[category_id] = replace(
            self.categories[category_id],
            product_count=count,
        )

    def _find_by_name(self, name: str) -> CategoryRecord | None:
        wanted = name.casefold()
        for category in self.categories.values():
            if category.name.casefold() == wanted:
                return category
        return None

    async def list_categories(self, *, include_inactive: bool) -> list[CategoryRecord]:
        rows = [
            category
            for category in self.categories.values()
            if include_inactive or category.is_active
        ]
        return sorted(rows, key=lambda row: (row.name.casefold(), str(row.id)))

    async def get_by_id(self, category_id: UUID) -> CategoryRecord | None:
        return self.categories.get(category_id)

    async def name_exists(self, name: str, *, exclude_id: UUID | None = None) -> bool:
        found = self._find_by_name(name)
        return found is not None and found.id != exclude_id

    async def insert_category(self, values: CategoryInsert) -> CategoryRecord | None:
        if self._find_by_name(values.name) is not None:
            return None
        timestamp = self._next_timestamp()
        record = CategoryRecord(
            id=uuid4(),
            name=values.name,
            description=values.description,
            is_active=True,
            product_count=0,
            created_at=timestamp,
            updated_at=timestamp,
        )
        self.categories[record.id] = record
        return record

    async def update_category(
        self,
        category_id: UUID,
        values: CategoryUpdateValues,
    ) -> CategoryRecord | None:
        current = self.categories.get(category_id)
        if current is None:
            return None
        other = self._find_by_name(values.name)
        if other is not None and other.id != category_id:
            return None
        updated = replace(
            current,
            name=values.name,
            description=values.description,
            updated_at=self._next_timestamp(),
        )
        self.categories[category_id] = updated
        return updated

    async def set_active(
        self,
        category_id: UUID,
        *,
        is_active: bool,
        actor_id: UUID,
        expected_active: bool,
        require_no_active_products: bool = False,
    ) -> CategoryRecord | None:
        current = self.categories.get(category_id)
        if current is None:
            return None
        if current.is_active != expected_active:
            return None
        if require_no_active_products and current.product_count > 0:
            return None
        updated = replace(
            current,
            is_active=is_active,
            updated_at=self._next_timestamp(),
        )
        self.categories[category_id] = updated
        return updated
