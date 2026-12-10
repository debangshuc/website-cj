from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app


def test_local_defaults_are_development_friendly() -> None:
    settings = Settings(_env_file=None, app_env="local")

    assert settings.docs_enabled is True
    assert settings.allowed_origins == ["http://localhost:3000"]
    assert settings.is_production is False


def test_production_disables_docs_and_rejects_wildcard_cors() -> None:
    settings = Settings(
        _env_file=None,
        app_env="production",
        cors_origins="https://inventory.example.com",
        supabase_url="https://project.supabase.co",
    )
    application = create_app(settings)

    assert settings.docs_enabled is False
    assert application.docs_url is None
    assert application.redoc_url is None
    assert application.openapi_url is None

    with pytest.raises(ValidationError, match=r"wildcard|\*"):
        Settings(_env_file=None, app_env="production", cors_origins="*")


def test_cors_origins_are_parsed_and_normalized() -> None:
    settings = Settings(
        _env_file=None,
        app_env="local",
        cors_origins=(
            " http://localhost:3000/ , https://inventory.example.com, http://localhost:3000 "
        ),
    )

    assert settings.allowed_origins == [
        "http://localhost:3000",
        "https://inventory.example.com",
    ]


async def test_allowed_origin_gets_cors_headers(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"Origin": "http://localhost:3000"})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["access-control-expose-headers"] == "X-Request-ID"


async def test_disallowed_origin_gets_no_cors_header(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"Origin": "https://evil.example.com"})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


async def test_preflight_is_allowed_and_cached(client: AsyncClient) -> None:
    response = await client.options(
        "/health",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["access-control-max-age"] == "600"
    assert response.headers.get("access-control-allow-credentials") != "true"


async def test_docs_route_is_not_served_in_production() -> None:
    application = create_app(
        Settings(
            _env_file=None,
            app_env="production",
            cors_origins="https://inventory.example.com",
            supabase_url="https://project.supabase.co",
        )
    )
    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        docs = await http_client.get("/docs")
        openapi = await http_client.get("/openapi.json")

    assert docs.status_code == 404
    assert openapi.status_code == 404
    assert docs.json()["error"]["code"] == "NOT_FOUND"
