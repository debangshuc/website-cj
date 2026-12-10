"""Request/response schemas for `/me`."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class MeData(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: Literal["owner", "staff"]
    is_active: bool
    permissions: list[str]


class MeEnvelope(BaseModel):
    data: MeData


class MeUpdate(BaseModel):
    """Only `full_name` is editable; extra fields are rejected."""

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=2, max_length=120)

    @field_validator("full_name", mode="before")
    @classmethod
    def _strip_full_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value
