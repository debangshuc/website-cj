"""FastAPI application factory.

FND-02 provides the scaffold only: settings, CORS, request IDs, structured logging,
database plumbing, the error envelope, and health endpoints. Feature routes belong
to later tickets.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.core.auth import JwksCache
from app.core.config import Settings, get_settings
from app.core.db import dispose_engine
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware
from app.modules.admin.router import router as admin_users_router
from app.modules.admin.settings_router import (
    meta_router,
    payment_methods_router,
    settings_router,
)
from app.modules.catalog.router import categories_router
from app.modules.catalog.router import router as catalog_router
from app.modules.exports.router import router as exports_router
from app.modules.identity.router import router as identity_router
from app.modules.insights.activity_router import router as activity_router
from app.modules.insights.reports_router import router as reports_router
from app.modules.insights.router import router as insights_router
from app.modules.inventory.router import router as inventory_router
from app.modules.sales.router import router as sales_router

CORS_ALLOW_METHODS = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
CORS_ALLOW_HEADERS = ["Authorization", "Content-Type", "Accept", "X-Request-ID"]
CORS_EXPOSE_HEADERS = ["X-Request-ID"]
CORS_MAX_AGE_SECONDS = 600


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the application. Tests pass explicit settings; runtime uses the env."""
    resolved = settings or get_settings()
    configure_logging(resolved)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await dispose_engine()

    application = FastAPI(
        title=resolved.app_name,
        version=resolved.app_version,
        docs_url="/docs" if resolved.docs_enabled else None,
        redoc_url="/redoc" if resolved.docs_enabled else None,
        openapi_url="/openapi.json" if resolved.docs_enabled else None,
        lifespan=lifespan,
    )
    application.state.settings = resolved
    application.state.jwks_cache = JwksCache(
        resolved.resolved_jwks_url or None,
        cache_ttl_seconds=resolved.auth_jwks_cache_seconds,
    )

    # Starlette wraps in reverse add order: add CORS first so the request context
    # middleware is outermost and also covers preflight responses.
    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved.allowed_origins,
        allow_credentials=False,
        allow_methods=CORS_ALLOW_METHODS,
        allow_headers=CORS_ALLOW_HEADERS,
        expose_headers=CORS_EXPOSE_HEADERS,
        max_age=CORS_MAX_AGE_SECONDS,
    )
    application.add_middleware(RequestContextMiddleware)

    register_exception_handlers(application)
    application.include_router(health_router)
    application.include_router(identity_router)
    application.include_router(meta_router)
    application.include_router(admin_users_router)
    application.include_router(settings_router)
    application.include_router(payment_methods_router)
    application.include_router(catalog_router)
    application.include_router(categories_router)
    application.include_router(inventory_router)
    application.include_router(sales_router)
    application.include_router(exports_router)
    application.include_router(insights_router)
    application.include_router(reports_router)
    application.include_router(activity_router)

    return application


app = create_app()
