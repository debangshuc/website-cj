"""CSV export orchestration: filters, streaming and the activity entry.

Both endpoints are Owner-only. They reuse the product and sales list filter builders so
the export validates and interprets query params exactly like the list endpoints, then
stream every matching row instead of one page. The activity entry is written after the
last row, so a failed mid-stream export is not recorded as a completed download.
"""

from __future__ import annotations

import csv
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime
from io import StringIO
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.activity import ActivityEntry, ActivityWriter, SqlActivityWriter
from app.core.auth import CurrentUser
from app.core.dates import ist_today
from app.core.permissions import require_owner
from app.modules.catalog.models import ProductFilters, ProductRepository
from app.modules.catalog.service import build_product_filters
from app.modules.exports.csv_format import (
    BOM,
    LINETERMINATOR,
    PRODUCT_HEADERS,
    SALES_HEADERS,
    product_filename,
    product_row,
    sale_line_row,
    sales_filename,
)
from app.modules.sales.models import SaleFilters, SalesRepository
from app.modules.sales.service import build_sale_filters, resolve_sale_date_range

_DEFAULT_PAGE = 1
_DEFAULT_PAGE_SIZE = 25


def now() -> datetime:
    """Current UTC time; tests monkeypatch this for the dated products filename."""
    return datetime.now(UTC)


@dataclass(frozen=True, slots=True)
class PreparedExport:
    """A download filename and the streamed CSV body."""

    filename: str
    content: AsyncIterator[bytes]


class ExportService:
    """Build streamed, filter-aware CSVs for the Owner."""

    def __init__(
        self,
        products: ProductRepository,
        sales: SalesRepository,
        session: AsyncSession,
        *,
        activity: ActivityWriter | None = None,
    ) -> None:
        self._products = products
        self._sales = sales
        self._session = session
        self._activity = activity or SqlActivityWriter(session)

    @asynccontextmanager
    async def _mutation(self) -> AsyncIterator[None]:
        """Commit the activity entry, rolling back on failure."""
        try:
            yield
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    async def prepare_products(
        self,
        user: CurrentUser,
        *,
        q: str | None,
        category_id: UUID | None,
        stock: str,
        sort: str,
        include_archived: bool,
    ) -> PreparedExport:
        """Validate product filters and return a stream of every matching product."""
        require_owner(user)
        filters = build_product_filters(
            user,
            q=q,
            category_id=category_id,
            stock=stock,
            sort=sort,
            page=_DEFAULT_PAGE,
            page_size=_DEFAULT_PAGE_SIZE,
            include_archived=include_archived,
        )
        filename = product_filename(ist_today(now()))
        metadata: dict[str, Any] = {
            "stock": filters.stock or "all",
            "include_archived": filters.include_archived,
            "sort": filters.sort,
        }
        if filters.category_id is not None:
            metadata["category_id"] = str(filters.category_id)
        return PreparedExport(
            filename=filename,
            content=self._products_csv(user, filters, metadata),
        )

    async def prepare_sales(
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
    ) -> PreparedExport:
        """Validate sales filters and return a stream of every matching sale line."""
        require_owner(user)
        resolved_from, resolved_to = resolve_sale_date_range(from_date, to_date)
        filters = build_sale_filters(
            user,
            q=q,
            from_date=resolved_from,
            to_date=resolved_to,
            payment_method_id=payment_method_id,
            status=status,
            product_id=product_id,
            sort=sort,
            page=_DEFAULT_PAGE,
            page_size=_DEFAULT_PAGE_SIZE,
        )
        metadata: dict[str, Any] = {
            "from": resolved_from.isoformat(),
            "to": resolved_to.isoformat(),
            "status": filters.status or "all",
            "sort": filters.sort,
        }
        if filters.payment_method_id is not None:
            metadata["payment_method_id"] = str(filters.payment_method_id)
        if filters.product_id is not None:
            metadata["product_id"] = str(filters.product_id)
        return PreparedExport(
            filename=sales_filename(resolved_from, resolved_to),
            content=self._sales_csv(user, filters, metadata),
        )

    async def _products_csv(
        self,
        user: CurrentUser,
        filters: ProductFilters,
        metadata: dict[str, Any],
    ) -> AsyncIterator[bytes]:
        count = 0
        buffer = StringIO(newline="")
        writer = csv.writer(buffer, lineterminator=LINETERMINATOR)
        yield BOM.encode("utf-8")
        writer.writerow(PRODUCT_HEADERS)
        yield _drain(buffer)
        async for record in self._products.iter_for_export(filters):
            writer.writerow(product_row(record))
            count += 1
            yield _drain(buffer)
        await self._record_export(
            user,
            entity="products",
            row_count=count,
            metadata=metadata,
        )

    async def _sales_csv(
        self,
        user: CurrentUser,
        filters: SaleFilters,
        metadata: dict[str, Any],
    ) -> AsyncIterator[bytes]:
        count = 0
        buffer = StringIO(newline="")
        writer = csv.writer(buffer, lineterminator=LINETERMINATOR)
        yield BOM.encode("utf-8")
        writer.writerow(SALES_HEADERS)
        yield _drain(buffer)
        async for record in self._sales.iter_lines_for_export(filters):
            writer.writerow(sale_line_row(record))
            count += 1
            yield _drain(buffer)
        await self._record_export(
            user,
            entity="sales",
            row_count=count,
            metadata=metadata,
        )

    async def _record_export(
        self,
        user: CurrentUser,
        *,
        entity: str,
        row_count: int,
        metadata: dict[str, Any],
    ) -> None:
        payload = {**metadata, "row_count": row_count}
        async with self._mutation():
            await self._activity.record(
                ActivityEntry(
                    actor_id=user.id,
                    actor_name=user.full_name,
                    action="export.downloaded",
                    entity_type="export",
                    summary=f"Exported {entity} CSV ({row_count} rows)",
                    metadata=payload,
                )
            )


def _drain(buffer: StringIO) -> bytes:
    """Read and clear a StringIO buffer so each CSV row becomes one response chunk."""
    value = buffer.getvalue()
    buffer.seek(0)
    buffer.truncate(0)
    return value.encode("utf-8")


__all__ = ["ExportService", "PreparedExport", "now"]
