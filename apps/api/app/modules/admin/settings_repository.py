"""SQLAlchemy repository for settings, payment methods and `/meta` lookups.

All methods participate in the caller's transaction; the service decides when to
commit so a mutation and its activity entry stay atomic.
"""

from __future__ import annotations

from typing import Any, cast
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.settings_models import (
    BusinessSettingsRecord,
    CategoryOptionRecord,
    PaymentMethodRecord,
    PaymentMethodUpdateValues,
    SettingsUpdateValues,
)

_BUSINESS_COLUMNS = """
  business_name,
  address,
  phone,
  email::text as email,
  logo_path,
  currency,
  timezone,
  default_low_stock_threshold,
  receipt_footer,
  alerts_enabled,
  updated_at
"""

_PAYMENT_COLUMNS = """
  id,
  name::text as name,
  is_active,
  sort_order,
  created_at,
  updated_at
"""

_SELECT_BUSINESS = text(f"select {_BUSINESS_COLUMNS} from public.business_settings where id = 1")

_UPDATE_BUSINESS = text(
    f"""
    update public.business_settings
       set business_name = :business_name,
           address = :address,
           phone = :phone,
           email = cast(:email as extensions.citext),
           default_low_stock_threshold = :default_low_stock_threshold,
           receipt_footer = :receipt_footer,
           alerts_enabled = :alerts_enabled,
           updated_by = :actor_id
     where id = 1
    returning {_BUSINESS_COLUMNS}
    """
)

_SET_LOGO = text(
    f"""
    update public.business_settings
       set logo_path = :logo_path,
           updated_by = :actor_id
     where id = 1
    returning {_BUSINESS_COLUMNS}
    """
)

_SELECT_ACTIVE_CATEGORIES = text(
    """
    select id, name::text as name
    from public.categories
    where is_active
    order by lower(name) asc, id asc
    """
)

_SELECT_PAYMENT_METHODS = text(
    f"""
    select {_PAYMENT_COLUMNS}
    from public.payment_methods
    where :include_inactive or is_active
    order by sort_order asc, lower(name) asc, id asc
    """
)

_SELECT_PAYMENT_METHOD = text(
    f"""
    select {_PAYMENT_COLUMNS}
    from public.payment_methods
    where id = :payment_method_id
    """
)

_PAYMENT_NAME_EXISTS = text(
    """
    select exists (
      select 1
      from public.payment_methods
      where lower(name::text) = lower(:name) and id <> :exclude_id
    )
    """
)

_NEXT_PAYMENT_SORT_ORDER = text(
    "select coalesce(max(sort_order), 0) + 10 from public.payment_methods"
)

_INSERT_PAYMENT_METHOD = text(
    """
    insert into public.payment_methods (name, sort_order)
    values (:name, :sort_order)
    on conflict (name) do nothing
    returning id
    """
)

_UPDATE_PAYMENT_METHOD = text(
    f"""
    update public.payment_methods
       set name = coalesce(cast(:name as extensions.citext), name),
           sort_order = coalesce(cast(:sort_order as integer), sort_order)
     where id = :payment_method_id
    returning {_PAYMENT_COLUMNS}
    """
)


def _to_business(row: Any) -> BusinessSettingsRecord:
    return BusinessSettingsRecord(
        business_name=str(row.business_name),
        address=str(row.address) if row.address is not None else None,
        phone=str(row.phone) if row.phone is not None else None,
        email=str(row.email) if row.email is not None else None,
        logo_path=str(row.logo_path) if row.logo_path is not None else None,
        currency=str(row.currency),
        timezone=str(row.timezone),
        default_low_stock_threshold=int(row.default_low_stock_threshold),
        receipt_footer=str(row.receipt_footer) if row.receipt_footer is not None else None,
        alerts_enabled=bool(row.alerts_enabled),
        updated_at=row.updated_at,
    )


def _to_payment_method(row: Any) -> PaymentMethodRecord:
    return PaymentMethodRecord(
        id=row.id,
        name=str(row.name),
        is_active=bool(row.is_active),
        sort_order=int(row.sort_order),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _is_duplicate_payment_method(exc: IntegrityError) -> bool:
    constraint = getattr(exc.orig, "constraint_name", None)
    if constraint == "payment_methods_name_key":
        return True
    return "payment_methods_name_key" in str(exc.orig)


class SqlSettingsRepository:
    """Read and write the settings singleton and payment methods."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_business_settings(self) -> BusinessSettingsRecord | None:
        result = await self._session.execute(_SELECT_BUSINESS)
        row = result.mappings().one_or_none()
        return _to_business(row) if row is not None else None

    async def update_settings(
        self,
        values: SettingsUpdateValues,
    ) -> BusinessSettingsRecord | None:
        result = await self._session.execute(
            _UPDATE_BUSINESS,
            {
                "business_name": values.business_name,
                "address": values.address,
                "phone": values.phone,
                "email": values.email,
                "default_low_stock_threshold": values.default_low_stock_threshold,
                "receipt_footer": values.receipt_footer,
                "alerts_enabled": values.alerts_enabled,
                "actor_id": values.actor_id,
            },
        )
        row = result.mappings().one_or_none()
        return _to_business(row) if row is not None else None

    async def set_logo_path(
        self,
        logo_path: str | None,
        *,
        actor_id: UUID,
    ) -> BusinessSettingsRecord | None:
        result = await self._session.execute(
            _SET_LOGO,
            {"logo_path": logo_path, "actor_id": actor_id},
        )
        row = result.mappings().one_or_none()
        return _to_business(row) if row is not None else None

    async def list_active_categories(self) -> list[CategoryOptionRecord]:
        result = await self._session.execute(_SELECT_ACTIVE_CATEGORIES)
        return [
            CategoryOptionRecord(id=row.id, name=str(row.name)) for row in result.mappings().all()
        ]

    async def list_payment_methods(
        self,
        *,
        include_inactive: bool,
    ) -> list[PaymentMethodRecord]:
        result = await self._session.execute(
            _SELECT_PAYMENT_METHODS,
            {"include_inactive": include_inactive},
        )
        return [_to_payment_method(row) for row in result.mappings().all()]

    async def get_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord | None:
        result = await self._session.execute(
            _SELECT_PAYMENT_METHOD,
            {"payment_method_id": payment_method_id},
        )
        row = result.mappings().one_or_none()
        return _to_payment_method(row) if row is not None else None

    async def payment_method_name_exists(
        self,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> bool:
        result = await self._session.execute(
            _PAYMENT_NAME_EXISTS,
            {"name": name, "exclude_id": exclude_id or UUID(int=0)},
        )
        return bool(result.scalar_one())

    async def next_payment_method_sort_order(self) -> int:
        result = await self._session.execute(_NEXT_PAYMENT_SORT_ORDER)
        return int(result.scalar_one())

    async def insert_payment_method(
        self,
        *,
        name: str,
        sort_order: int,
    ) -> PaymentMethodRecord | None:
        result = await self._session.execute(
            _INSERT_PAYMENT_METHOD,
            {"name": name, "sort_order": sort_order},
        )
        payment_method_id = result.scalar_one_or_none()
        if payment_method_id is None:
            return None
        return await self.get_payment_method(cast(UUID, payment_method_id))

    async def update_payment_method(
        self,
        payment_method_id: UUID,
        values: PaymentMethodUpdateValues,
    ) -> PaymentMethodRecord | None:
        try:
            # Savepoint so a unique-violation race maps to DUPLICATE_PAYMENT_METHOD
            # without poisoning the caller's transaction.
            async with self._session.begin_nested():
                result = await self._session.execute(
                    _UPDATE_PAYMENT_METHOD,
                    {
                        "payment_method_id": payment_method_id,
                        "name": values.name,
                        "sort_order": values.sort_order,
                    },
                )
                row = result.mappings().one_or_none()
        except IntegrityError as exc:
            if _is_duplicate_payment_method(exc):
                return None
            raise
        return _to_payment_method(row) if row is not None else None

    async def set_payment_method_active(
        self,
        payment_method_id: UUID,
        *,
        is_active: bool,
        expected_active: bool,
    ) -> PaymentMethodRecord | None:
        result = await self._session.execute(
            text(
                f"""
                update public.payment_methods m
                   set is_active = :is_active
                 where m.id = :payment_method_id
                   and m.is_active = :expected_active
                   and (
                     :is_active
                     or exists (
                       select 1
                       from public.payment_methods other
                       where other.is_active and other.id <> m.id
                     )
                   )
                returning {_PAYMENT_COLUMNS}
                """
            ),
            {
                "payment_method_id": payment_method_id,
                "is_active": is_active,
                "expected_active": expected_active,
            },
        )
        row = result.mappings().one_or_none()
        return _to_payment_method(row) if row is not None else None
