"""Identity module public interface.

Feature modules import `CurrentUserDep` for authentication and `require_owner` /
`require_permission` from `app.core.permissions` for route guards.
"""

from __future__ import annotations

from app.core.auth import CurrentUser
from app.core.permissions import require_owner, require_permission
from app.modules.identity.dependencies import (
    CurrentUserDep,
    ProfileRepositoryDep,
    get_current_user,
)
from app.modules.identity.service import resolve_user, update_profile

__all__ = [
    "CurrentUser",
    "CurrentUserDep",
    "ProfileRepositoryDep",
    "get_current_user",
    "require_owner",
    "require_permission",
    "resolve_user",
    "update_profile",
]
