"""Request/response schemas for user administration (06-api-contract.md §13)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, cast
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StrictBool,
    field_validator,
    model_validator,
)

from app.modules.admin.models import UserRecord


class UserData(BaseModel):
    """The contract fields only: never tokens, hashes or password data."""

    id: UUID
    email: str
    full_name: str
    role: Literal["owner", "staff"]
    status: Literal["invited", "active", "inactive"]
    created_at: datetime
    last_seen_at: datetime | None

    @classmethod
    def from_record(cls, record: UserRecord) -> UserData:
        return cls(
            id=record.id,
            email=record.email,
            full_name=record.full_name,
            role=cast(Literal["owner", "staff"], record.role),
            status=record.status,
            created_at=record.created_at,
            last_seen_at=record.last_seen_at,
        )


class UserEnvelope(BaseModel):
    data: UserData


class UserListEnvelope(BaseModel):
    data: list[UserData]


class InviteUserRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    role: Literal["owner", "staff"] = "staff"

    @field_validator("full_name", mode="before")
    @classmethod
    def _strip_full_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class UpdateUserRequest(BaseModel):
    """At least one mutable field is required; everything else is rejected."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["owner", "staff"] | None = None
    is_active: StrictBool | None = None

    @model_validator(mode="after")
    def _require_change(self) -> UpdateUserRequest:
        if self.role is None and self.is_active is None:
            raise ValueError("At least one of role or is_active is required.")
        return self
