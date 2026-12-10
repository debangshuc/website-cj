"""Shared test fixtures.

The scaffold is testable without a database: `/health` never touches it and
`/health/ready` is exercised by stubbing `app.core.db.check_database`.
"""

from __future__ import annotations

import os

os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("LOG_LEVEL", "warning")

from collections.abc import AsyncIterator

import pytest
from fastapi import APIRouter, FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.errors import ApiError
from app.main import create_app

test_router = APIRouter(tags=["test-only"])


@test_router.get("/__test__/validation")
async def validation_probe(q: int) -> dict[str, int]:
    """Lets tests trigger a real RequestValidationError."""
    return {"q": q}


@test_router.get("/__test__/api-error")
async def api_error_probe() -> None:
    raise ApiError(
        "INSUFFICIENT_STOCK",
        "Not enough stock for 2 item(s).",
        details={"items": [{"product_id": "abc", "requested": 5, "available": 3}]},
    )


@test_router.get("/__test__/boom")
async def boom_probe() -> None:
    raise RuntimeError("secret detail that must never reach the client")


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
    )


@pytest.fixture
def app(settings: Settings) -> FastAPI:
    application = create_app(settings)
    application.include_router(test_router)
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client
