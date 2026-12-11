"""CSV export endpoints (06-api-contract.md §14). Owner only.

Both responses stream UTF-8 with a BOM and CRLF line endings. Filters match the
corresponding list endpoint, but every matching row is exported rather than one page.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.core.permissions import require_owner
from app.modules.exports.dependencies import ExportServiceDep
from app.modules.identity.dependencies import CurrentUserDep

router = APIRouter(prefix="/exports", tags=["exports"])

_CSV_MEDIA_TYPE = "text/csv; charset=utf-8"


def _download(content: AsyncIterator[bytes], filename: str) -> StreamingResponse:
    return StreamingResponse(
        content,
        media_type=_CSV_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/products.csv",
    response_class=StreamingResponse,
    summary="Export every product matching the list filters (Owner only)",
)
async def export_products(
    user: CurrentUserDep,
    service: ExportServiceDep,
    q: Annotated[str | None, Query(description="Name or SKU partial match")] = None,
    category: Annotated[UUID | None, Query(description="Category id")] = None,
    stock: Annotated[str, Query(description="all, in, low, out or archived")] = "all",
    sort: Annotated[str, Query(description="Allowlisted sort value")] = "name_asc",
    include_archived: Annotated[bool, Query(description="Include archived products")] = False,
) -> StreamingResponse:
    require_owner(user)
    prepared = await service.prepare_products(
        user,
        q=q,
        category_id=category,
        stock=stock,
        sort=sort,
        include_archived=include_archived,
    )
    return _download(prepared.content, prepared.filename)


@router.get(
    "/sales.csv",
    response_class=StreamingResponse,
    summary="Export every matching sale line (Owner only)",
)
async def export_sales(
    user: CurrentUserDep,
    service: ExportServiceDep,
    q: Annotated[str | None, Query(description="Sale code, customer name or phone")] = None,
    from_date: Annotated[
        date | None,
        Query(alias="from", description="Inclusive IST start date"),
    ] = None,
    to_date: Annotated[
        date | None,
        Query(alias="to", description="Inclusive IST end date"),
    ] = None,
    payment: Annotated[UUID | None, Query(description="Payment method id")] = None,
    status_filter: Annotated[
        str,
        Query(alias="status", description="all, completed or void"),
    ] = "all",
    product: Annotated[UUID | None, Query(description="Sales containing this product")] = None,
    sort: Annotated[
        str,
        Query(description="sold_at_desc, sold_at_asc, total_desc or profit_desc"),
    ] = "sold_at_desc",
) -> StreamingResponse:
    require_owner(user)
    prepared = await service.prepare_sales(
        user,
        q=q,
        from_date=from_date,
        to_date=to_date,
        payment_method_id=payment,
        status=status_filter,
        product_id=product,
        sort=sort,
    )
    return _download(prepared.content, prepared.filename)


__all__ = ["router"]
