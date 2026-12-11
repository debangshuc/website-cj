"""Request/response schemas for `/meta`, settings and payment methods.

Validation mirrors 06-api-contract.md §6/§12, 09-business-rules.md §7 and the
settings screen rules: names are trimmed, business name 2-120, address ≤ 300,
phone ≤ 30 with a restricted character set, receipt footer ≤ 300.
"""

from __future__ import annotations

import re
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StrictBool,
    field_validator,
    model_validator,
)

from app.modules.admin.settings_models import (
    CategoryOptionRecord,
    PaymentMethodRecord,
)

_PHONE_PATTERN = re.compile(r"^[0-9+()\-\s]+$")


def _strip(value: object) -> object:
    return value.strip() if isinstance(value, str) else value


def _blank_to_none(value: object) -> object:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


class MetaBusinessData(BaseModel):
    business_name: str
    address: str | None
    phone: str | None
    email: str | None
    logo_url: str | None


class MetaReceiptData(BaseModel):
    receipt_footer: str | None


class CategoryOptionData(BaseModel):
    id: UUID
    name: str

    @classmethod
    def from_record(cls, record: CategoryOptionRecord) -> CategoryOptionData:
        return cls(id=record.id, name=record.name)


class PaymentMethodOptionData(BaseModel):
    id: UUID
    name: str

    @classmethod
    def from_record(cls, record: PaymentMethodRecord) -> PaymentMethodOptionData:
        return cls(id=record.id, name=record.name)


class MetaData(BaseModel):
    business: MetaBusinessData
    receipt: MetaReceiptData
    timezone: str
    currency: str
    default_low_stock_threshold: int
    max_image_bytes: int
    categories: list[CategoryOptionData]
    payment_methods: list[PaymentMethodOptionData]


class MetaEnvelope(BaseModel):
    data: MetaData


class BusinessSettingsData(BaseModel):
    business_name: str
    address: str | None
    phone: str | None
    email: str | None
    logo_url: str | None


class InventorySettingsData(BaseModel):
    default_low_stock_threshold: int


class ReceiptSettingsData(BaseModel):
    receipt_footer: str | None


class AlertsSettingsData(BaseModel):
    alerts_enabled: bool


class PaymentMethodData(BaseModel):
    id: UUID
    name: str
    is_active: bool
    sort_order: int

    @classmethod
    def from_record(cls, record: PaymentMethodRecord) -> PaymentMethodData:
        return cls(
            id=record.id,
            name=record.name,
            is_active=record.is_active,
            sort_order=record.sort_order,
        )


class SettingsData(BaseModel):
    business: BusinessSettingsData
    inventory: InventorySettingsData
    receipt: ReceiptSettingsData
    alerts: AlertsSettingsData
    payment_methods: list[PaymentMethodData]
    currency: str
    timezone: str


class SettingsEnvelope(BaseModel):
    data: SettingsData


class BusinessSettingsUpdate(BaseModel):
    """A full business section save; the screen sends every field."""

    model_config = ConfigDict(extra="forbid")

    business_name: str = Field(min_length=2, max_length=120)
    address: str | None = Field(default=None, max_length=300)
    phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None

    @field_validator("business_name", mode="before")
    @classmethod
    def _strip_business_name(cls, value: object) -> object:
        return _strip(value)

    @field_validator("address", "phone", mode="before")
    @classmethod
    def _clean_optional_text(cls, value: object) -> object:
        return _blank_to_none(value)

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: object) -> object:
        return _blank_to_none(value)

    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, value: str | None) -> str | None:
        if value is not None and not _PHONE_PATTERN.fullmatch(value):
            raise ValueError("Use digits, spaces, +, - and parentheses only.")
        return value


class BusinessSettingsEnvelope(BaseModel):
    data: BusinessSettingsData


class InventorySettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    default_low_stock_threshold: int = Field(ge=0, le=100_000)


class InventorySettingsEnvelope(BaseModel):
    data: InventorySettingsData


class ReceiptSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    receipt_footer: str | None = Field(default=None, max_length=300)

    @field_validator("receipt_footer", mode="before")
    @classmethod
    def _clean_footer(cls, value: object) -> object:
        return _blank_to_none(value)


class ReceiptSettingsEnvelope(BaseModel):
    data: ReceiptSettingsData


class AlertsSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alerts_enabled: StrictBool


class AlertsSettingsEnvelope(BaseModel):
    data: AlertsSettingsData


class PaymentMethodCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=40)
    sort_order: int | None = Field(default=None, ge=0, le=100_000)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        return _strip(value)


class PaymentMethodUpdate(BaseModel):
    """At least one mutable field is required; everything else is rejected."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=40)
    sort_order: int | None = Field(default=None, ge=0, le=100_000)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        return _strip(value)

    @model_validator(mode="after")
    def _require_change(self) -> PaymentMethodUpdate:
        if self.name is None and self.sort_order is None:
            raise ValueError("At least one of name or sort_order is required.")
        return self


class PaymentMethodEnvelope(BaseModel):
    data: PaymentMethodData


class PaymentMethodListEnvelope(BaseModel):
    data: list[PaymentMethodData]


class StorageData(BaseModel):
    used_bytes: int
    limit_bytes: int
    used_pct: float
    image_count: int
    warning: bool


class StorageEnvelope(BaseModel):
    data: StorageData
