"""Profile domain records and repository interface."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True, slots=True)
class ProfileRecord:
    id: UUID
    email: str
    full_name: str
    role: str
    is_active: bool


class ProfileRepository(Protocol):
    async def get_by_id(self, user_id: UUID) -> ProfileRecord | None: ...

    async def update_full_name(self, user_id: UUID, full_name: str) -> ProfileRecord | None: ...
