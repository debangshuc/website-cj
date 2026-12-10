"""Health and readiness probes (06-api-contract.md §15)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import cast

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.core import db
from app.core.config import Settings
from app.core.errors import error_response
from app.core.logging import get_logger

router = APIRouter(tags=["health"])
logger = get_logger("app.health")


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


@router.get("/health", summary="Liveness probe (does not touch the database)")
async def health(request: Request) -> JSONResponse:
    settings = cast(Settings, request.app.state.settings)
    return JSONResponse(
        content={
            "status": "ok",
            "version": settings.app_version,
            "time": _utc_now_iso(),
        }
    )


@router.get("/health/ready", summary="Readiness probe (database ping)")
async def readiness(request: Request) -> JSONResponse:
    try:
        await db.check_database()
    except Exception:
        logger.warning("readiness_check_failed", exc_info=True)
        return error_response(
            request,
            status_code=503,
            code="SERVICE_UNAVAILABLE",
            message="Database is unavailable.",
        )
    return JSONResponse(content={"status": "ready"})
