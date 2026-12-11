"""Domain records and repository interfaces for settings and payment methods.

The admin module owns `public.business_settings` and `public.payment_methods`
(06-api-contract.md §6, §12; 05-data-model.md §4.2-4.3). Records are immutable
snapshots so responses can be built after a write without a second identity-map read.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True, slots=True)
class BusinessSettingsRecord:
    """The singleton business settings row."""

    business_name: str
    address: str | None
    phone: str | None
    email: str | None
    logo_path: str | None
    currency: str
    timezone: str
    default_low_stock_threshold: int
    receipt_footer: str | None
    alerts_enabled: bool
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class CategoryOptionRecord:
    """Minimal active category used by `/meta` and settings pickers."""

    id: UUID
    name: str


@dataclass(frozen=True, slots=True)
class PaymentMethodRecord:
    """One payment method; inactive rows are retained for history."""

    id: UUID
    name: str
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class MetaRecord:
    """The Staff-safe `/meta` payload source."""

    business: BusinessSettingsRecord
    categories: tuple[CategoryOptionRecord, ...]
    payment_methods: tuple[PaymentMethodRecord, ...]


@dataclass(frozen=True, slots=True)
class SettingsSnapshotRecord:
    """Everything the Owner settings page renders."""

    business: BusinessSettingsRecord
    payment_methods: tuple[PaymentMethodRecord, ...]


@dataclass(frozen=True, slots=True)
class StorageUsageRecord:
    """Bytes used against the configured 1 GB budget."""

    used_bytes: int
    limit_bytes: int
    used_pct: float
    image_count: int
    warning: bool


@dataclass(frozen=True, slots=True)
class SettingsUpdateValues:
    """A complete settings write for one section update.

    Sections are merged by the service from the current row, then persisted in one
    statement so the singleton row is always internally consistent.
    """

    business_name: str
    address: str | None
    phone: str | None
    email: str | None
    default_low_stock_threshold: int
    receipt_footer: str | None
    alerts_enabled: bool
    actor_id: UUID


@dataclass(frozen=True, slots=True)
class PaymentMethodUpdateValues:
    """Partial update for a payment method: absent fields are left unchanged."""

    name: str | None
    sort_order: int | None


class SettingsRepository(Protocol):
    """Persistence boundary for settings, payment methods and meta lookups."""

    async def get_business_settings(self) -> BusinessSettingsRecord | None: ...

    async def update_settings(
        self,
        values: SettingsUpdateValues,
    ) -> BusinessSettingsRecord | None: ...

    async def set_logo_path(
        self,
        logo_path: str | None,
        *,
        actor_id: UUID,
    ) -> BusinessSettingsRecord | None: ...

    async def list_active_categories(self) -> list[CategoryOptionRecord]: ...

    async def list_payment_methods(
        self,
        *,
        include_inactive: bool,
    ) -> list[PaymentMethodRecord]: ...

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None: ...

    async def payment_method_name_exists(
        self,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> bool: ...

    async def next_payment_method_sort_order(self) -> int: ...

    async def insert_payment_method(
        self,
        *,
        name: str,
        sort_order: int,
    ) -> PaymentMethodRecord | None: ...

    async def update_payment_method(
        self,
        payment_method_id: UUID,
        values: PaymentMethodUpdateValues,
    ) -> PaymentMethodRecord | None: ...

    async def set_payment_method_active(
        self,
        payment_method_id: UUID,
        *,
        is_active: bool,
        expected_active: bool,
    ) -> PaymentMethodRecord | None: ...
