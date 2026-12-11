"""In-memory settings/payment-method repository for BE-ADM-01 API tests.

Mirrors the repository contract; SQL behaviour is checked separately by the opt-in
PostgreSQL smoke test. No database, network or hosted project is touched.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import FastAPI
from tests.auth_support import (
    JWKS_URL,
    FakeJwks,
    FakeProfileRepository,
    LocalKey,
    owner_profile,
    staff_profile,
)
from tests.catalog_support import FakeSession
from tests.image_support import FakeStorageAdapter

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.admin.settings_dependencies import get_settings_repository
from app.modules.admin.settings_models import (
    BusinessSettingsRecord,
    CategoryOptionRecord,
    PaymentMethodRecord,
    PaymentMethodUpdateValues,
    SettingsUpdateValues,
)
from app.modules.catalog.dependencies import get_storage_adapter
from app.modules.identity.dependencies import get_profile_repository

SERVICE_KEY = "test-service-role-key"

BASE_TIME = datetime(2026, 12, 11, 9, 0, tzinfo=UTC)

CATEGORY_ACCESSORIES = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1")
CATEGORY_APPAREL = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2")

CASH_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1")
UPI_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2")
CARD_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3")
INACTIVE_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4")


def default_business(**changes: object) -> BusinessSettingsRecord:
    base = BusinessSettingsRecord(
        business_name="Retro Chibi",
        address="123 Example Street, City, State 000000",
        phone="+91 98765 43210",
        email="hello@retrochibi.in",
        logo_path=None,
        currency="INR",
        timezone="Asia/Kolkata",
        default_low_stock_threshold=5,
        receipt_footer="Thank you for shopping with Retro Chibi.",
        alerts_enabled=True,
        updated_at=BASE_TIME,
    )
    return replace(base, **changes)


def default_categories() -> list[CategoryOptionRecord]:
    return [
        CategoryOptionRecord(id=CATEGORY_ACCESSORIES, name="Accessories"),
        CategoryOptionRecord(id=CATEGORY_APPAREL, name="Apparel"),
    ]


def default_payment_methods() -> list[PaymentMethodRecord]:
    return [
        PaymentMethodRecord(
            id=CASH_ID,
            name="Cash",
            is_active=True,
            sort_order=10,
            created_at=BASE_TIME,
            updated_at=BASE_TIME,
        ),
        PaymentMethodRecord(
            id=UPI_ID,
            name="UPI",
            is_active=True,
            sort_order=20,
            created_at=BASE_TIME,
            updated_at=BASE_TIME,
        ),
        PaymentMethodRecord(
            id=CARD_ID,
            name="Card",
            is_active=True,
            sort_order=30,
            created_at=BASE_TIME,
            updated_at=BASE_TIME,
        ),
        PaymentMethodRecord(
            id=INACTIVE_ID,
            name="Cheque",
            is_active=False,
            sort_order=40,
            created_at=BASE_TIME,
            updated_at=BASE_TIME,
        ),
    ]


class FakeSettingsRepository:
    """Deterministic repository state for settings and payment-method tests."""

    def __init__(
        self,
        *,
        business: BusinessSettingsRecord | None = None,
        categories: list[CategoryOptionRecord] | None = None,
        payment_methods: list[PaymentMethodRecord] | None = None,
    ) -> None:
        self.business = business if business is not None else default_business()
        self.categories = list(categories) if categories is not None else default_categories()
        methods = payment_methods if payment_methods is not None else default_payment_methods()
        self.payment_methods: dict[UUID, PaymentMethodRecord] = {
            method.id: method for method in methods
        }
        self._clock = 0

    def _next_timestamp(self) -> datetime:
        self._clock += 1
        return BASE_TIME + timedelta(minutes=self._clock)

    def _find_by_name(self, name: str) -> PaymentMethodRecord | None:
        wanted = name.casefold()
        for method in self.payment_methods.values():
            if method.name.casefold() == wanted:
                return method
        return None

    async def get_business_settings(self) -> BusinessSettingsRecord | None:
        return self.business

    async def update_settings(
        self,
        values: SettingsUpdateValues,
    ) -> BusinessSettingsRecord | None:
        self.business = replace(
            self.business,
            business_name=values.business_name,
            address=values.address,
            phone=values.phone,
            email=values.email,
            default_low_stock_threshold=values.default_low_stock_threshold,
            receipt_footer=values.receipt_footer,
            alerts_enabled=values.alerts_enabled,
            updated_at=self._next_timestamp(),
        )
        return self.business

    async def set_logo_path(
        self,
        logo_path: str | None,
        *,
        actor_id: UUID,
    ) -> BusinessSettingsRecord | None:
        self.business = replace(
            self.business,
            logo_path=logo_path,
            updated_at=self._next_timestamp(),
        )
        return self.business

    async def list_active_categories(self) -> list[CategoryOptionRecord]:
        return list(self.categories)

    async def list_payment_methods(
        self,
        *,
        include_inactive: bool,
    ) -> list[PaymentMethodRecord]:
        methods = [
            method
            for method in self.payment_methods.values()
            if include_inactive or method.is_active
        ]
        return sorted(
            methods,
            key=lambda method: (method.sort_order, method.name.casefold(), str(method.id)),
        )

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None:
        return self.payment_methods.get(payment_method_id)

    async def payment_method_name_exists(
        self,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> bool:
        found = self._find_by_name(name)
        return found is not None and found.id != exclude_id

    async def next_payment_method_sort_order(self) -> int:
        if not self.payment_methods:
            return 10
        return max(method.sort_order for method in self.payment_methods.values()) + 10

    async def insert_payment_method(
        self,
        *,
        name: str,
        sort_order: int,
    ) -> PaymentMethodRecord | None:
        if self._find_by_name(name) is not None:
            return None
        record = PaymentMethodRecord(
            id=uuid4(),
            name=name,
            is_active=True,
            sort_order=sort_order,
            created_at=self._next_timestamp(),
            updated_at=BASE_TIME,
        )
        record = replace(record, updated_at=record.created_at)
        self.payment_methods[record.id] = record
        return record

    async def update_payment_method(
        self,
        payment_method_id: UUID,
        values: PaymentMethodUpdateValues,
    ) -> PaymentMethodRecord | None:
        current = self.payment_methods.get(payment_method_id)
        if current is None:
            return None
        if values.name is not None:
            other = self._find_by_name(values.name)
            if other is not None and other.id != payment_method_id:
                return None
        updated = replace(
            current,
            name=values.name if values.name is not None else current.name,
            sort_order=(values.sort_order if values.sort_order is not None else current.sort_order),
            updated_at=self._next_timestamp(),
        )
        self.payment_methods[payment_method_id] = updated
        return updated

    async def set_payment_method_active(
        self,
        payment_method_id: UUID,
        *,
        is_active: bool,
        expected_active: bool,
    ) -> PaymentMethodRecord | None:
        current = self.payment_methods.get(payment_method_id)
        if current is None or current.is_active != expected_active:
            return None
        if not is_active and not any(
            method.is_active
            for method in self.payment_methods.values()
            if method.id != payment_method_id
        ):
            return None
        updated = replace(
            current,
            is_active=is_active,
            updated_at=self._next_timestamp(),
        )
        self.payment_methods[payment_method_id] = updated
        return updated


@dataclass
class SettingsState:
    repository: FakeSettingsRepository
    session: FakeSession
    storage: FakeStorageAdapter
    profiles: FakeProfileRepository


def make_state(
    *,
    business: BusinessSettingsRecord | None = None,
    storage_objects: list[tuple[str, bytes]] | None = None,
) -> SettingsState:
    return SettingsState(
        repository=FakeSettingsRepository(business=business),
        session=FakeSession(),
        storage=FakeStorageAdapter(*(storage_objects or [])),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


def make_app(
    state: SettingsState,
    *,
    key: LocalKey,
    settings: Settings | None = None,
) -> FastAPI:
    resolved = settings or Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
        supabase_service_role_key=SERVICE_KEY,
    )
    application = create_app(resolved)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=FakeJwks(key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: state.session
    application.dependency_overrides[get_settings_repository] = lambda: state.repository
    application.dependency_overrides[get_storage_adapter] = lambda: state.storage
    application.dependency_overrides[get_profile_repository] = lambda: state.profiles
    return application
