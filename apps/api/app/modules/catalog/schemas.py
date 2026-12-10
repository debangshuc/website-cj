"""Request and response schemas for the product and category endpoints
(06-api-contract.md §8, §9).

Owner and Staff responses are separate models so cost fields are absent—not merely
``null``—for Staff. Request models reject unknown fields: stock, `is_active` and image
are not editable through the product endpoints.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.catalog.models import CategoryRecord, ProductRecord

MAX_UNIT_PRICE_PAISE = 100_000_000
MAX_LOW_STOCK_THRESHOLD = 100_000
MAX_OPENING_STOCK = 100_000
MAX_DESCRIPTION_LENGTH = 1_000
MAX_NOTE_LENGTH = 300
MAX_SEARCH_LENGTH = 100

MoneyPaise = Annotated[int, Field(strict=True, ge=0, le=MAX_UNIT_PRICE_PAISE)]
Threshold = Annotated[int, Field(strict=True, ge=0, le=MAX_LOW_STOCK_THRESHOLD)]
OpeningStock = Annotated[int, Field(strict=True, ge=0, le=MAX_OPENING_STOCK)]

_SKU_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$")


def _validate_name(value: str | None) -> str | None:
    if value is None:
        return None
    name = value.strip()
    if not 2 <= len(name) <= 120:
        raise ValueError("Enter a name between 2 and 120 characters.")
    return name


def _validate_sku(value: str | None) -> str | None:
    if value is None:
        return None
    sku = value.strip()
    if not sku:
        return None
    if not _SKU_PATTERN.fullmatch(sku):
        raise ValueError(
            "Use 2-40 letters, numbers, dots, dashes or underscores; "
            "the first character must be a letter or number."
        )
    return sku


def _validate_description(value: str | None) -> str | None:
    if value is None:
        return None
    description = value.strip()
    if not description:
        return None
    if len(description) > MAX_DESCRIPTION_LENGTH:
        raise ValueError("Keep the description to 1,000 characters or fewer.")
    return description


def _validate_note(value: str | None) -> str | None:
    if value is None:
        return None
    note = value.strip()
    if not note:
        return None
    if len(note) > MAX_NOTE_LENGTH:
        raise ValueError("Keep the note to 300 characters or fewer.")
    return note


def _aware_timestamp(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Provide a timezone-aware timestamp.")
    return value


class ProductCreate(BaseModel):
    """`POST /products` payload. `sku` omitted/blank means auto-generate."""

    model_config = ConfigDict(extra="forbid")

    name: str
    sku: str | None = None
    description: str | None = None
    category_id: UUID
    purchase_price_paise: MoneyPaise
    selling_price_paise: MoneyPaise
    low_stock_threshold: Threshold | None = None
    opening_stock: OpeningStock = 0
    opening_note: str | None = None

    _name = field_validator("name")(_validate_name)
    _sku_value = field_validator("sku")(_validate_sku)
    _description = field_validator("description")(_validate_description)
    _opening_note = field_validator("opening_note")(_validate_note)


class ProductUpdate(BaseModel):
    """`PATCH /products/{id}` payload. Stock, image and `is_active` are not editable."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    sku: str | None = None
    description: str | None = None
    category_id: UUID | None = None
    purchase_price_paise: MoneyPaise | None = None
    selling_price_paise: MoneyPaise | None = None
    low_stock_threshold: Threshold | None = None
    expected_updated_at: datetime

    _name = field_validator("name")(_validate_name)
    _sku_value = field_validator("sku")(_validate_sku)
    _description = field_validator("description")(_validate_description)

    @field_validator("expected_updated_at")
    @classmethod
    def _timestamp_is_aware(cls, value: datetime) -> datetime:
        return _aware_timestamp(value)

    @model_validator(mode="after")
    def _has_editable_field(self) -> ProductUpdate:
        editable = self.model_fields_set - {"expected_updated_at"}
        if not editable:
            raise ValueError("Provide at least one field to update.")
        non_nullable = {
            "name",
            "sku",
            "category_id",
            "purchase_price_paise",
            "selling_price_paise",
            "low_stock_threshold",
        }
        for field in non_nullable & editable:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null.")
        return self


class ProductCategoryRef(BaseModel):
    id: UUID
    name: str


class ProductItemBase(BaseModel):
    id: UUID
    name: str
    sku: str
    description: str | None
    category: ProductCategoryRef
    selling_price_paise: int
    stock_quantity: int
    low_stock_threshold: int
    stock_status: Literal["in", "low", "out", "archived"]
    image_url: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ProductItem(ProductItemBase):
    """Owner view: includes purchase cost and derived financial fields."""

    purchase_price_paise: int
    inventory_value_paise: int
    profit_margin_pct: float | None


class StaffProductItem(ProductItemBase):
    """Staff view: the three cost fields are absent from the model entirely."""


class ProductEnvelope(BaseModel):
    data: ProductItem


class StaffProductEnvelope(BaseModel):
    data: StaffProductItem


class ListMeta(BaseModel):
    page: int
    page_size: int
    total: int
    total_pages: int


class InventorySummary(BaseModel):
    total_products: int
    in_stock: int
    low_stock: int
    out_of_stock: int


class OwnerInventorySummary(InventorySummary):
    inventory_value_paise: int


class ProductListEnvelope(BaseModel):
    data: list[ProductItem]
    meta: ListMeta
    summary: OwnerInventorySummary


class StaffProductListEnvelope(BaseModel):
    data: list[StaffProductItem]
    meta: ListMeta
    summary: InventorySummary


class SkuSuggestionData(BaseModel):
    sku: str


class SkuSuggestionEnvelope(BaseModel):
    data: SkuSuggestionData


def _category(record: ProductRecord) -> ProductCategoryRef:
    return ProductCategoryRef(id=record.category_id, name=record.category_name)


def _image_url(record: ProductRecord, image_base_url: str | None) -> str | None:
    if not record.image_path or not image_base_url:
        return None
    return f"{image_base_url}/{record.image_path}"


def product_item(record: ProductRecord, *, image_base_url: str | None) -> ProductItem:
    return ProductItem(
        id=record.id,
        name=record.name,
        sku=record.sku,
        description=record.description,
        category=_category(record),
        purchase_price_paise=record.purchase_price_paise,
        selling_price_paise=record.selling_price_paise,
        stock_quantity=record.stock_quantity,
        low_stock_threshold=record.low_stock_threshold,
        stock_status=record.stock_status,
        inventory_value_paise=record.inventory_value_paise,
        profit_margin_pct=record.profit_margin_pct,
        image_url=_image_url(record, image_base_url),
        is_active=record.is_active,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def staff_product_item(
    record: ProductRecord,
    *,
    image_base_url: str | None,
) -> StaffProductItem:
    return StaffProductItem(
        id=record.id,
        name=record.name,
        sku=record.sku,
        description=record.description,
        category=_category(record),
        selling_price_paise=record.selling_price_paise,
        stock_quantity=record.stock_quantity,
        low_stock_threshold=record.low_stock_threshold,
        stock_status=record.stock_status,
        image_url=_image_url(record, image_base_url),
        is_active=record.is_active,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


MAX_CATEGORY_NAME_LENGTH = 60
MAX_CATEGORY_DESCRIPTION_LENGTH = 300


def _validate_category_name(value: str | None) -> str | None:
    if value is None:
        return None
    name = value.strip()
    if not 1 <= len(name) <= MAX_CATEGORY_NAME_LENGTH:
        raise ValueError("Enter a category name between 1 and 60 characters.")
    return name


def _validate_category_description(value: str | None) -> str | None:
    if value is None:
        return None
    description = value.strip()
    if not description:
        return None
    if len(description) > MAX_CATEGORY_DESCRIPTION_LENGTH:
        raise ValueError("Keep the description to 300 characters or fewer.")
    return description


class CategoryCreate(BaseModel):
    """`POST /categories` payload (06-api-contract.md §9)."""

    model_config = ConfigDict(extra="forbid")

    name: str
    description: str | None = None

    _name = field_validator("name")(_validate_category_name)
    _description = field_validator("description")(_validate_category_description)


class CategoryUpdate(BaseModel):
    """`PATCH /categories/{id}` payload; at least one field is required."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    description: str | None = None

    _name = field_validator("name")(_validate_category_name)
    _description = field_validator("description")(_validate_category_description)

    @model_validator(mode="after")
    def _has_editable_field(self) -> CategoryUpdate:
        editable = self.model_fields_set
        if not editable:
            raise ValueError("Provide at least one field to update.")
        if "name" in editable and self.name is None:
            raise ValueError("name cannot be null.")
        return self


class CategoryItem(BaseModel):
    id: UUID
    name: str
    description: str | None
    is_active: bool
    product_count: int
    created_at: datetime
    updated_at: datetime


class CategoryEnvelope(BaseModel):
    data: CategoryItem


class CategoryListEnvelope(BaseModel):
    data: list[CategoryItem]


def category_item(record: CategoryRecord) -> CategoryItem:
    return CategoryItem(
        id=record.id,
        name=record.name,
        description=record.description,
        is_active=record.is_active,
        product_count=record.product_count,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )
