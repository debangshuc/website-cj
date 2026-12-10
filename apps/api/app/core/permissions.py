"""Role permission catalogue and route guards (03-personas-and-permissions.md §3).

The permission list drives UI visibility only; the API still enforces every route
guard server-side. Roles come from `profiles`, never from JWT claims.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Literal, TypeGuard

from app.core.errors import ApiError

if TYPE_CHECKING:
    from app.core.auth import CurrentUser

Role = Literal["owner", "staff"]
ROLES: tuple[Role, ...] = ("owner", "staff")

OWNER_PERMISSIONS: tuple[str, ...] = (
    "dashboard.view",
    "dashboard.financials",
    "products.view",
    "products.manage",
    "products.cost",
    "stock.adjust",
    "stock.restock",
    "categories.manage",
    "sales.view",
    "sales.create",
    "sales.void",
    "sales.financials",
    "reports.view",
    "settings.manage",
    "users.manage",
    "exports.download",
    "activity.view",
)

STAFF_PERMISSIONS: tuple[str, ...] = (
    "dashboard.view",
    "products.view",
    "stock.adjust",
    "sales.view",
    "sales.create",
)

PERMISSIONS_BY_ROLE: dict[Role, tuple[str, ...]] = {
    "owner": OWNER_PERMISSIONS,
    "staff": STAFF_PERMISSIONS,
}


def is_role(value: object) -> TypeGuard[Role]:
    """True when `value` is one of the two application roles."""
    return isinstance(value, str) and value in ROLES


def permissions_for(role: str) -> list[str]:
    """Permission list for a role, in catalogue order."""
    if role == "owner":
        return list(OWNER_PERMISSIONS)
    if role == "staff":
        return list(STAFF_PERMISSIONS)
    return []


def has_permission(user: CurrentUser, permission: str) -> bool:
    return permission in permissions_for(user.role)


def require_permission(user: CurrentUser, permission: str) -> CurrentUser:
    """Return `user` or raise 403 FORBIDDEN when the permission is missing."""
    if not user.is_active:
        raise ApiError("ACCOUNT_INACTIVE", "This account is inactive.")
    if not has_permission(user, permission):
        raise ApiError("FORBIDDEN", "You do not have permission to perform this action.")
    return user


def require_owner(user: CurrentUser) -> CurrentUser:
    """Return `user` or raise 403 FORBIDDEN unless their database role is Owner."""
    if not user.is_active:
        raise ApiError("ACCOUNT_INACTIVE", "This account is inactive.")
    if user.role != "owner":
        raise ApiError("FORBIDDEN", "Owner access is required.")
    return user
