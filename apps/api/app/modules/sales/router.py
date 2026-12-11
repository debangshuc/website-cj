"""Create-sale endpoint (06-api-contract.md §10).

Both Owner and Staff can record a sale. The response is role-aware: Owner sees cost and
profit totals, Staff sees totals only. `201` means a sale was created; `200` means the
request replayed an existing sale for the same `client_reference`.
"""

from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.modules.identity.dependencies import CurrentUserDep
from app.modules.sales.dependencies import SalesServiceDep
from app.modules.sales.schemas import (
    SaleCreate,
    SaleEnvelope,
    StaffSaleEnvelope,
    sale_out,
    staff_sale_out,
)

router = APIRouter(prefix="/sales", tags=["sales"])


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
