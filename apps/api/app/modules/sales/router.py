"""Sales endpoints (06-api-contract.md §10).

Both Owner and Staff can record and read sales. Responses are role-aware: Owner sees
cost and profit fields, Staff receives totals only. Listing supports search, IST date
range, payment/status/product filters, allowlisted sort and pagination; the summary
always excludes voided sales. Voiding is Owner-only and one-way; it returns the voided
sale with its stored totals and lines intact.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response, status

from app.modules.catalog.schemas import ListMeta
from app.modules.identity.dependencies import CurrentUserDep
from app.modules.sales.dependencies import SalesServiceDep
from app.modules.sales.schemas import (
    SaleCreate,
    SaleDetailEnvelope,
    SaleEnvelope,
    SaleListEnvelope,
    SaleVoid,
    StaffSaleEnvelope,
    StaffSaleListEnvelope,
    owner_sale_summary,
    sale_detail_out,
    sale_list_item,
    sale_out,
    staff_sale_list_item,
    staff_sale_out,
    staff_sale_summary,
)

router = APIRouter(prefix="/sales", tags=["sales"])


def _list_meta(page: int, page_size: int, total: int) -> ListMeta:
    total_pages = (total + page_size - 1) // page_size if total else 0
    return ListMeta(page=page, page_size=page_size, total=total, total_pages=total_pages)


@router.get(
    "",
    response_model=SaleListEnvelope | StaffSaleListEnvelope,
    summary="List sales with search, filters, sort and pagination",
)
async def list_sales(
    user: CurrentUserDep,
    service: SalesServiceDep,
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
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, description="Default 25, maximum 100")] = 25,
) -> SaleListEnvelope | StaffSaleListEnvelope:
    result = await service.list_sales(
        user,
        q=q,
        from_date=from_date,
        to_date=to_date,
        payment_method_id=payment,
        status=status_filter,
        product_id=product,
        sort=sort,
        page=page,
        page_size=page_size,
    )
    meta = _list_meta(page, page_size, result.total)
    if user.is_owner:
        return SaleListEnvelope(
            data=[sale_list_item(item) for item in result.items],
            meta=meta,
            summary=owner_sale_summary(result.summary),
        )
    return StaffSaleListEnvelope(
        data=[staff_sale_list_item(item) for item in result.items],
        meta=meta,
        summary=staff_sale_summary(result.summary),
    )


@router.get(
    "/{sale_id}",
    response_model=SaleDetailEnvelope | StaffSaleEnvelope,
    summary="Sale detail with items and audit metadata",
)
async def get_sale(
    sale_id: UUID,
    user: CurrentUserDep,
    service: SalesServiceDep,
) -> SaleDetailEnvelope | StaffSaleEnvelope:
    sale = await service.get_sale(user, sale_id)
    if user.is_owner:
        return SaleDetailEnvelope(data=sale_detail_out(sale))
    return StaffSaleEnvelope(data=staff_sale_out(sale))


@router.post(
    "/{sale_id}/void",
    response_model=SaleEnvelope,
    summary="Void a completed sale and restore its stock (Owner only)",
)
async def void_sale(
    sale_id: UUID,
    payload: SaleVoid,
    user: CurrentUserDep,
    service: SalesServiceDep,
) -> SaleEnvelope:
    sale = await service.void_sale(user, sale_id, payload)
    return SaleEnvelope(data=sale_out(sale))


@router.post(
    "",
    response_model=SaleEnvelope | StaffSaleEnvelope,
    status_code=status.HTTP_201_CREATED,
    summary="Record a sale (Owner and Staff)",
)
async def create_sale(
    payload: SaleCreate,
    response: Response,
    user: CurrentUserDep,
    service: SalesServiceDep,
) -> SaleEnvelope | StaffSaleEnvelope:
    result = await service.create_sale(user, payload)
    if not result.created:
        response.status_code = status.HTTP_200_OK
    if user.is_owner:
        return SaleEnvelope(data=sale_out(result.sale))
    return StaffSaleEnvelope(data=staff_sale_out(result.sale))
