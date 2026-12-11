"""Sales service: create/void transaction, snapshots, idempotency and stock ledger.

`POST /sales` is one transaction (05-data-model.md §7.1, 09-business-rules.md §5.2):

1. validate the role, date, payment method, line count and duplicate products;
2. lock every affected product row in ascending id order (no deadlocks);
3. reject missing, archived or under-stocked products before writing anything;
4. snapshot product name/SKU/unit cost and the payment method name;
5. compute totals, cost and profit in integer paise;
6. insert the sale and its lines, decrement stock and append one `sale` movement per
   line, then write the `sale.created` activity entry and commit.

Any failure rolls back the whole unit of work: there is no partial sale. Retries are
made safe by the unique `client_reference`; a replay returns the stored sale and a
changed payload returns `409 IDEMPOTENCY_CONFLICT`.

`POST /sales/{id}/void` is one transaction (05-data-model.md §7.2, 09-business-rules.md
§5.7): lock the sale, reject a repeat, lock every affected product in ascending id
order, block archived products before touching stock, add the sold quantities back,
append one positive `void` movement per line tied to the sale, mark the sale void with
its reason, write `sale.voided` and commit. Void is one-way in v1; it never restores
stock twice.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from typing import cast
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.dates import (
    MAX_DATE_RANGE_DAYS,
    inclusive_day_count,
    ist_day_end_exclusive,
    ist_day_start,
    ist_today,
)
from app.core.errors import ApiError
from app.core.permissions import require_permission
from app.modules.catalog.models import ProductRecord
from app.modules.inventory.models import InventoryRepository, MovementInsert
from app.modules.sales.models import (
    PaymentMethodRecord,
    SaleFilters,
    SaleInsert,
    SaleItemInsert,
    SaleItemRecord,
    SaleListResult,
    SaleRecord,
    SaleSort,
    SalesRepository,
    SaleStatus,
    SaleVoidUpdate,
)
from app.modules.sales.schemas import MAX_SALE_ITEMS, MAX_SEARCH_LENGTH, SaleCreate, SaleVoid

MAX_SALE_TOTAL_PAISE = 1_000_000_000_000
FUTURE_SALE_TOLERANCE = timedelta(minutes=5)
DEFAULT_SALES_RANGE_DAYS = 30
MAX_SALES_PAGE_SIZE = 100

_VALID_STATUS_FILTERS: frozenset[str] = frozenset({"all", "completed", "void"})
_VALID_SALE_SORTS: frozenset[str] = frozenset(
    {"sold_at_desc", "sold_at_asc", "total_desc", "profit_desc"}
)


def utcnow() -> datetime:
    """Current UTC time; tests monkeypatch this for date-boundary cases."""
    return datetime.now(UTC)


@dataclass(frozen=True, slots=True)
class CreatedSale:
    """The stored sale and whether this request created it or replayed an earlier one."""

    sale: SaleRecord
    created: bool


class SalesService:
    """Application service for recording sales."""

    def __init__(
        self,
        repository: SalesRepository,
        inventory: InventoryRepository,
        session: AsyncSession,
        *,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._repository = repository
        self._inventory = inventory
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

    async def list_sales(
        self,
        user: CurrentUser,
        *,
        q: str | None,
        from_date: date | None,
        to_date: date | None,
        payment_method_id: UUID | None,
        status: str,
        product_id: UUID | None,
        sort: str,
        page: int,
        page_size: int,
    ) -> SaleListResult:
        """Filtered, sorted and paginated sales for the current role."""
        require_permission(user, "sales.view")
        filters = build_sale_filters(
            user,
            q=q,
            from_date=from_date,
            to_date=to_date,
            payment_method_id=payment_method_id,
            status=status,
            product_id=product_id,
            sort=sort,
            page=page,
            page_size=page_size,
        )
        return await self._repository.list_sales(filters)

    async def get_sale(self, user: CurrentUser, sale_id: UUID) -> SaleRecord:
        """One sale with items and audit fields; serialization handles redaction."""
        require_permission(user, "sales.view")
        sale = await self._repository.get_by_id(sale_id)
        if sale is None:
            raise ApiError("NOT_FOUND", "Sale not found.")
        return sale

    async def create_sale(self, user: CurrentUser, payload: SaleCreate) -> CreatedSale:
        """Record a sale or replay the stored one for a repeated `client_reference`."""
        require_permission(user, "sales.create")
        _validate_unique_products(payload)

        # A replay is answered from the stored sale before validating mutable state
        # such as an active payment method: the sale already exists.
        existing = await self._repository.get_by_client_reference(payload.client_reference)
        if existing is not None:
            return _replay(existing, payload)

        payment_method = await self._active_payment_method(payload.payment_method_id)
        sold_at = _validated_sold_at(payload.sold_at)

        try:
            async with self._mutation():
                result = await self._create(user, payload, payment_method, sold_at)
        except IntegrityError:
            # A concurrent request with the same client reference won the unique
            # index. The rolled-back transaction changed nothing; replay the winner.
            existing = await self._repository.get_by_client_reference(payload.client_reference)
            if existing is None:
                raise
            return _replay(existing, payload)
        return result

    async def void_sale(self, user: CurrentUser, sale_id: UUID, payload: SaleVoid) -> SaleRecord:
        """Void a completed sale, restoring stock and excluding it from aggregates."""
        require_permission(user, "sales.void")
        reason = payload.reason
        voided_at = utcnow()

        async with self._mutation():
            sale = await self._repository.lock_sale(sale_id)
            if sale is None:
                raise ApiError("NOT_FOUND", "Sale not found.")
            if sale.status == "void":
                raise ApiError("SALE_ALREADY_VOID", "This sale was already voided.")

            products = await self._void_products(sale)

            # Stock is restored with the products still locked, in ascending id
            # order. The sale row lock means only one void can get here.
            quantities = {item.product_id: item.quantity for item in sale.items}
            for product in products:
                quantity = quantities[product.id]
                balance_after = product.stock_quantity + quantity
                updated = await self._inventory.apply_stock_change(
                    product.id,
                    stock_quantity=balance_after,
                    purchase_price_paise=None,
                    actor_id=user.id,
                )
                if updated is None:
                    raise ApiError("NOT_FOUND", "One or more products no longer exist.")
                await self._inventory.insert_movement(
                    MovementInsert(
                        product_id=product.id,
                        movement_type="void",
                        quantity_delta=quantity,
                        balance_after=balance_after,
                        unit_cost_paise=None,
                        reason=None,
                        note=None,
                        sale_id=sale.id,
                        actor_id=user.id,
                        actor_name=user.full_name,
                    )
                )

            voided = await self._repository.void_sale(
                sale.id,
                SaleVoidUpdate(
                    reason=reason,
                    voided_at=voided_at,
                    actor_id=user.id,
                    actor_name=user.full_name,
                ),
            )
            if voided is None:
                # The row lock makes this unreachable unless a concurrent writer
                # bypassed the service; never restore stock twice.
                raise ApiError("SALE_ALREADY_VOID", "This sale was already voided.")

            units = sum(quantities.values())
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="sale.voided",
                    entity_type="sale",
                    entity_id=sale.id,
                    summary=(
                        f"Voided sale {sale.sale_code} ({units} unit{'s' if units != 1 else ''})"
                    ),
                    metadata={
                        "sale_code": sale.sale_code,
                        "item_count": len(sale.items),
                        "units_count": units,
                        "total_paise": sale.total_paise,
                        "reason": reason,
                    },
                )
            )
        return voided

    async def _void_products(self, sale: SaleRecord) -> list[ProductRecord]:
        """Lock the sale's products and reject archived ones before any write."""
        product_ids = sorted({item.product_id for item in sale.items}, key=str)
        products = await self._repository.lock_products(product_ids)
        locked = {product.id: product for product in products}

        missing = [str(product_id) for product_id in product_ids if product_id not in locked]
        if missing:
            raise ApiError(
                "NOT_FOUND",
                "One or more products no longer exist.",
                details={"product_ids": missing},
            )

        archived = [product for product in products if not product.is_active]
        if archived:
            raise ApiError(
                "PRODUCT_ARCHIVED",
                (
                    "This sale contains archived products. Restore the product, void the "
                    "sale, then adjust and archive it again."
                ),
                details={
                    "items": [
                        {
                            "product_id": str(product.id),
                            "product_name": product.name,
                            "sku": product.sku,
                        }
                        for product in archived
                    ]
                },
            )
        return products

    async def _create(
        self,
        user: CurrentUser,
        payload: SaleCreate,
        payment_method: PaymentMethodRecord,
        sold_at: datetime,
    ) -> CreatedSale:
        products = await self._locked_products(payload)

        # A retry can arrive while the original request holds the product locks. Now
        # that those locks are ours, re-check the reference: the original is committed
        # by this point, so the retry replays instead of failing on reduced stock.
        existing = await self._repository.get_by_client_reference(payload.client_reference)
        if existing is not None:
            return _replay(existing, payload)

        lines = _price_lines(payload, products)

        subtotal = sum(line.line_total_paise for line in lines)
        total_cost = sum(line.line_cost_paise for line in lines)
        if subtotal > MAX_SALE_TOTAL_PAISE:
            raise ApiError("VALIDATION_ERROR", "The sale total is too large.")

        sale_code = await self._repository.next_sale_code()
        sale = await self._repository.insert_sale(
            SaleInsert(
                sale_code=sale_code,
                client_reference=payload.client_reference,
                sold_at=sold_at,
                payment_method_id=payment_method.id,
                payment_method_name=payment_method.name,
                customer_name=payload.customer_name,
                customer_phone=payload.customer_phone,
                note=payload.note,
                subtotal_paise=subtotal,
                total_paise=subtotal,
                total_cost_paise=total_cost,
                gross_profit_paise=subtotal - total_cost,
                actor_id=user.id,
                actor_name=user.full_name,
            )
        )
        items = await self._repository.insert_items(sale.id, lines)

        # `products` is already in ascending id order, which is the lock order the
        # ledger and void paths rely on.
        for product, line in zip(products, lines, strict=True):
            balance_after = product.stock_quantity - line.quantity
            updated = await self._inventory.apply_stock_change(
                product.id,
                stock_quantity=balance_after,
                purchase_price_paise=None,
                actor_id=user.id,
            )
            if updated is None:
                raise ApiError("INTERNAL_ERROR", "An unexpected error occurred.")
            await self._inventory.insert_movement(
                MovementInsert(
                    product_id=product.id,
                    movement_type="sale",
                    quantity_delta=-line.quantity,
                    balance_after=balance_after,
                    unit_cost_paise=None,
                    reason=None,
                    note=None,
                    sale_id=sale.id,
                    actor_id=user.id,
                    actor_name=user.full_name,
                )
            )

        units = sum(line.quantity for line in lines)
        await self._activity.record(
            ActivityEntry(
                actor_id=user.id,
                actor_name=user.full_name,
                action="sale.created",
                entity_type="sale",
                entity_id=sale.id,
                summary=(
                    f"Recorded sale {sale_code} "
                    f"({len(items)} item{'s' if len(items) != 1 else ''}, "
                    f"{units} unit{'s' if units != 1 else ''})"
                ),
                metadata={
                    "sale_code": sale_code,
                    "item_count": len(items),
                    "units_count": units,
                    "total_paise": subtotal,
                    "payment_method_name": payment_method.name,
                },
            )
        )
        return CreatedSale(sale=replace(sale, items=items), created=True)

    async def _active_payment_method(self, payment_method_id: UUID) -> PaymentMethodRecord:
        payment_method = await self._repository.get_payment_method(payment_method_id)
        if payment_method is None or not payment_method.is_active:
            raise ApiError("VALIDATION_ERROR", "Choose an active payment method.")
        return payment_method

    async def _locked_products(self, payload: SaleCreate) -> list[ProductRecord]:
        product_ids = sorted((line.product_id for line in payload.items), key=str)
        products = await self._repository.lock_products(product_ids)
        locked = {product.id: product for product in products}

        missing = [str(product_id) for product_id in product_ids if product_id not in locked]
        if missing:
            raise ApiError(
                "NOT_FOUND",
                "One or more products no longer exist.",
                details={"product_ids": missing},
            )

        archived = [product for product in products if not product.is_active]
        if archived:
            raise ApiError(
                "PRODUCT_ARCHIVED",
                "Archived products cannot be sold.",
                details={
                    "items": [
                        {
                            "product_id": str(product.id),
                            "product_name": product.name,
                            "sku": product.sku,
                        }
                        for product in archived
                    ]
                },
            )

        requested = {line.product_id: line.quantity for line in payload.items}
        insufficient = []
        for product in products:
            quantity = requested[product.id]
            if quantity > product.stock_quantity:
                insufficient.append(
                    {
                        "product_id": str(product.id),
                        "product_name": product.name,
                        "requested": quantity,
                        "available": product.stock_quantity,
                    }
                )
        if insufficient:
            raise ApiError(
                "INSUFFICIENT_STOCK",
                f"Not enough stock for {len(insufficient)} item(s).",
                details={"items": insufficient},
            )
        return products


def resolve_sale_date_range(
    from_date: date | None,
    to_date: date | None,
    *,
    now: datetime | None = None,
) -> tuple[date, date]:
    """Resolve the inclusive IST date range used by `GET /sales` and its CSV export."""
    today = ist_today(now or utcnow())
    resolved_to = to_date if to_date is not None else today
    resolved_from = (
        from_date
        if from_date is not None
        else resolved_to - timedelta(days=DEFAULT_SALES_RANGE_DAYS - 1)
    )
    if resolved_from > resolved_to:
        raise ApiError("INVALID_FILTER", "Choose a valid date range.")
    if inclusive_day_count(resolved_from, resolved_to) > MAX_DATE_RANGE_DAYS:
        raise ApiError("RANGE_TOO_LARGE", "Choose a range of 731 days or fewer.")
    return resolved_from, resolved_to


def build_sale_filters(
    user: CurrentUser,
    *,
    q: str | None,
    from_date: date | None,
    to_date: date | None,
    payment_method_id: UUID | None,
    status: str,
    product_id: UUID | None,
    sort: str,
    page: int,
    page_size: int,
) -> SaleFilters:
    """Validate `GET /sales` query params and resolve the IST date range."""
    search = q.strip() if q is not None else None
    if search == "":
        search = None
    if search is not None and len(search) > MAX_SEARCH_LENGTH:
        raise ApiError("VALIDATION_ERROR", "Search is too long.")

    resolved_from, resolved_to = resolve_sale_date_range(from_date, to_date)

    normalized_status = status.strip().lower()
    if normalized_status not in _VALID_STATUS_FILTERS:
        raise ApiError("INVALID_FILTER", "Unsupported status filter.")

    if sort not in _VALID_SALE_SORTS:
        raise ApiError("INVALID_SORT", "Unsupported sort value.")
    if sort == "profit_desc" and not user.is_owner:
        raise ApiError("INVALID_SORT", "Unsupported sort value.")

    if page < 1:
        raise ApiError("VALIDATION_ERROR", "Page must be 1 or greater.")
    if not 1 <= page_size <= MAX_SALES_PAGE_SIZE:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Choose a page size between 1 and {MAX_SALES_PAGE_SIZE}.",
        )

    status_filter: SaleStatus | None = (
        None if normalized_status == "all" else cast(SaleStatus, normalized_status)
    )
    return SaleFilters(
        search=search,
        start_utc=ist_day_start(resolved_from),
        end_utc=ist_day_end_exclusive(resolved_to),
        payment_method_id=payment_method_id,
        status=status_filter,
        product_id=product_id,
        sort=cast(SaleSort, sort),
        page=page,
        page_size=page_size,
    )


def _validate_unique_products(payload: SaleCreate) -> None:
    if not payload.items:
        raise ApiError("VALIDATION_ERROR", "Add at least one product.")
    if len(payload.items) > MAX_SALE_ITEMS:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Add no more than {MAX_SALE_ITEMS} products.",
        )
    product_ids = [line.product_id for line in payload.items]
    if len(set(product_ids)) != len(product_ids):
        raise ApiError(
            "DUPLICATE_PRODUCT_LINE",
            "Each product can appear only once in a sale.",
        )


def _validated_sold_at(value: datetime | None) -> datetime:
    now = utcnow()
    if value is None:
        return now
    sold_at = value.astimezone(UTC)
    if sold_at > now + FUTURE_SALE_TOLERANCE:
        raise ApiError(
            "FUTURE_SALE_DATE",
            "Sales cannot be dated in the future.",
        )
    return sold_at


def _price_lines(
    payload: SaleCreate,
    products: Sequence[ProductRecord],
) -> tuple[SaleItemInsert, ...]:
    """Snapshot prices/costs and compute line arithmetic (09-business-rules §5.2)."""
    requested = {line.product_id: line for line in payload.items}
    lines: list[SaleItemInsert] = []
    for product in products:
        line = requested[product.id]
        unit_price = (
            line.unit_price_paise
            if line.unit_price_paise is not None
            else product.selling_price_paise
        )
        unit_cost = product.purchase_price_paise
        line_total = unit_price * line.quantity
        line_cost = unit_cost * line.quantity
        lines.append(
            SaleItemInsert(
                product_id=product.id,
                product_name=product.name,
                sku=product.sku,
                quantity=line.quantity,
                unit_price_paise=unit_price,
                unit_cost_paise=unit_cost,
                line_total_paise=line_total,
                line_cost_paise=line_cost,
                line_profit_paise=line_total - line_cost,
            )
        )
    return tuple(lines)


def _replay(existing: SaleRecord, payload: SaleCreate) -> CreatedSale:
    if not _payload_matches(existing, payload):
        raise ApiError(
            "IDEMPOTENCY_CONFLICT",
            "This client reference was already used for a different sale.",
            details={"sale_id": str(existing.id), "sale_code": existing.sale_code},
        )
    return CreatedSale(sale=existing, created=False)


def _payload_matches(existing: SaleRecord, payload: SaleCreate) -> bool:
    """Compare a retry against the stored sale using the contract's normalised payload.

    Omitted `sold_at` and omitted line prices match the values stored at creation, so
    replays stay idempotent even if the product's selling price changed in between.
    """
    if payload.sold_at is not None and payload.sold_at.astimezone(UTC) != existing.sold_at:
        return False
    if payload.payment_method_id != existing.payment_method_id:
        return False
    if payload.customer_name != existing.customer_name:
        return False
    if payload.customer_phone != existing.customer_phone:
        return False
    if payload.note != existing.note:
        return False
    if len(payload.items) != len(existing.items):
        return False

    stored: dict[UUID, SaleItemRecord] = {item.product_id: item for item in existing.items}
    for line in payload.items:
        item = stored.get(line.product_id)
        if item is None or line.quantity != item.quantity:
            return False
        if line.unit_price_paise is not None and line.unit_price_paise != item.unit_price_paise:
            return False
    return True


__all__ = ["CreatedSale", "SalesService", "utcnow"]
