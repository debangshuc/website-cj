"""FND-05 auth tests: JWT verification, profile resolution and `/me`.

All keys and JWKS documents are generated in memory. Nothing here contacts the real
Supabase JWKS endpoint or a database.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from tests.auth_support import (
    AUDIENCE,
    ISSUER,
    JWKS_URL,
    MISSING_ID,
    OWNER_ID,
    STAFF_ID,
    FakeJwks,
    FakeProfileRepository,
    LocalKey,
    generate_ec_key,
    generate_rsa_key,
    make_token,
    owner_profile,
    staff_profile,
)

from app.core.auth import CurrentUser, JwksCache, verify_access_token
from app.core.config import Settings
from app.core.errors import ApiError
from app.core.permissions import (
    OWNER_PERMISSIONS,
    STAFF_PERMISSIONS,
    has_permission,
    permissions_for,
    require_owner,
    require_permission,
)
from app.main import create_app
from app.modules.identity.dependencies import get_profile_repository


@pytest.fixture(scope="module")
def owner_key() -> LocalKey:
    return generate_rsa_key("test-key-owner")


@pytest.fixture(scope="module")
def rotated_key() -> LocalKey:
    return generate_rsa_key("test-key-rotated")


@pytest.fixture(scope="module")
def ec_key() -> LocalKey:
    return generate_ec_key("test-key-ec")


@pytest.fixture
def jwks(owner_key: LocalKey, ec_key: LocalKey) -> FakeJwks:
    return FakeJwks(owner_key, ec_key)


@pytest.fixture
def repository() -> FakeProfileRepository:
    return FakeProfileRepository(owner_profile(), staff_profile())


@pytest.fixture
def auth_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
    )


@pytest.fixture
def auth_app(
    auth_settings: Settings,
    jwks: FakeJwks,
    repository: FakeProfileRepository,
) -> FastAPI:
    application = create_app(auth_settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=jwks,
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_profile_repository] = lambda: repository
    return application


@pytest.fixture
async def auth_client(auth_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=auth_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def test_supabase_url_derives_jwks_url_and_issuer() -> None:
    settings = Settings(
        _env_file=None,
        app_env="test",
        supabase_url="https://project.supabase.co/",
    )

    assert settings.resolved_jwks_url == (
        "https://project.supabase.co/auth/v1/.well-known/jwks.json"
    )
    assert settings.resolved_jwt_issuer == "https://project.supabase.co/auth/v1"


def test_production_requires_auth_configuration() -> None:
    with pytest.raises(ValueError, match="SUPABASE_URL"):
        Settings(
            _env_file=None,
            app_env="production",
            cors_origins="https://inventory.example.com",
        )


async def test_valid_owner_token_resolves_profile_and_permissions(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["id"] == str(OWNER_ID)
    assert data["email"] == "owner@retrochibi.in"
    assert data["full_name"] == "Retro Chibi Owner"
    assert data["role"] == "owner"
    assert data["is_active"] is True
    assert data["permissions"] == list(OWNER_PERMISSIONS)
    assert response.headers["cache-control"] == "no-store"


async def test_valid_staff_token_returns_operational_subset(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, sub=STAFF_ID, role="staff")),
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["id"] == str(STAFF_ID)
    assert data["role"] == "staff"
    assert data["permissions"] == list(STAFF_PERMISSIONS)
    assert "products.cost" not in data["permissions"]
    assert "reports.view" not in data["permissions"]


async def test_es256_token_is_accepted(
    auth_client: AsyncClient,
    ec_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(ec_key, sub=STAFF_ID, role="staff", algorithm="ES256")),
    )

    assert response.status_code == 200
    assert response.json()["data"]["role"] == "staff"


async def test_non_uuid_subject_is_invalid(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, sub="not-a-uuid")),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_expired_token_is_too_expired(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, expires_in=-120)),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_EXPIRED"


async def test_not_yet_valid_token_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, not_before_offset=600)),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_wrong_issuer_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, issuer="https://evil.example.com/auth/v1")),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_wrong_audience_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, audience="anon")),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_unknown_kid_is_rejected_after_one_refresh(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    rotated_key: LocalKey,
    jwks: FakeJwks,
) -> None:
    first = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))
    assert first.status_code == 200
    assert jwks.calls == 1

    response = await auth_client.get("/me", headers=_bearer(make_token(rotated_key)))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"
    assert jwks.calls == 2


async def test_unknown_kid_refreshes_and_accepts_a_rotated_key(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    rotated_key: LocalKey,
    jwks: FakeJwks,
) -> None:
    first = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))
    assert first.status_code == 200
    assert jwks.calls == 1

    jwks.add(rotated_key)
    response = await auth_client.get("/me", headers=_bearer(make_token(rotated_key)))

    assert response.status_code == 200
    assert response.json()["data"]["id"] == str(OWNER_ID)
    assert jwks.calls == 2


async def test_jwks_is_cached_between_requests(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    jwks: FakeJwks,
) -> None:
    first = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))
    second = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))

    assert first.status_code == 200
    assert second.status_code == 200
    assert jwks.calls == 1


async def test_hs256_token_signed_with_public_key_material_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    jwks: FakeJwks,
) -> None:
    forged = make_token(
        owner_key,
        algorithm="HS256",
        signing_material="public-key-material-used-as-hmac-secret",
    )

    response = await auth_client.get("/me", headers=_bearer(forged))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"
    # The algorithm allowlist rejects the token before any JWKS fetch.
    assert jwks.calls == 0


async def test_tampered_signature_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    token = make_token(owner_key)
    replacement = "AA" if not token.endswith("AA") else "BB"
    tampered = f"{token[:-2]}{replacement}"

    response = await auth_client.get("/me", headers=_bearer(tampered))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_rsa_kid_with_es256_header_is_rejected_as_invalid(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    ec_key: LocalKey,
) -> None:
    # The token claims the RSA key's kid but is signed as ES256. Selecting the RSA
    # key must fail closed with 401, never escape as a 500 key-preparation error.
    forged = make_token(ec_key, algorithm="ES256", kid=owner_key.kid)

    response = await auth_client.get("/me", headers=_bearer(forged))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_ec_kid_with_rs256_header_is_rejected_as_invalid(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    ec_key: LocalKey,
) -> None:
    # The token claims the EC key's kid but is signed as RS256.
    forged = make_token(owner_key, algorithm="RS256", kid=ec_key.kid)

    response = await auth_client.get("/me", headers=_bearer(forged))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_future_issued_at_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, issued_at_offset=600)),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


@pytest.mark.parametrize("claim", ["sub", "exp", "iat", "iss", "aud"])
async def test_missing_required_claim_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    claim: str,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, omit_claim=claim)),
    )

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_missing_token_is_unauthenticated(auth_client: AsyncClient) -> None:
    response = await auth_client.get("/me")

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


async def test_malformed_token_is_invalid(
    auth_client: AsyncClient,
) -> None:
    response = await auth_client.get("/me", headers=_bearer("not-a-jwt"))

    assert response.status_code == 401
    assert _error(response)["code"] == "TOKEN_INVALID"


async def test_valid_token_without_profile_is_missing_profile(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get(
        "/me",
        headers=_bearer(make_token(owner_key, sub=MISSING_ID)),
    )

    assert response.status_code == 403
    assert _error(response)["code"] == "PROFILE_MISSING"


async def test_inactive_profile_is_rejected(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    repository: FakeProfileRepository,
) -> None:
    repository.profiles[OWNER_ID] = replace(owner_profile(), is_active=False)

    response = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))

    assert response.status_code == 403
    assert _error(response)["code"] == "ACCOUNT_INACTIVE"


async def test_role_claim_cannot_override_database_role(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    token = make_token(owner_key, sub=STAFF_ID, role="owner")

    response = await auth_client.get("/me", headers=_bearer(token))

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["role"] == "staff"
    assert data["permissions"] == list(STAFF_PERMISSIONS)
    assert "users.manage" not in data["permissions"]


async def test_me_response_contains_no_secrets(
    auth_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await auth_client.get("/me", headers=_bearer(make_token(owner_key)))

    assert response.status_code == 200
    assert set(response.json()["data"]) == {
        "id",
        "email",
        "full_name",
        "role",
        "is_active",
        "permissions",
    }
    body = response.text.lower()
    for forbidden in ("token", "password", "secret", "service_role", "private"):
        assert forbidden not in body


async def test_patch_me_updates_only_full_name(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    repository: FakeProfileRepository,
) -> None:
    response = await auth_client.patch(
        "/me",
        headers=_bearer(make_token(owner_key)),
        json={"full_name": "  New Owner Name  "},
    )

    assert response.status_code == 200
    assert response.json()["data"]["full_name"] == "New Owner Name"
    assert repository.updates == [(OWNER_ID, "New Owner Name")]
    assert repository.profiles[OWNER_ID].full_name == "New Owner Name"
    assert repository.profiles[OWNER_ID].role == "owner"


@pytest.mark.parametrize(
    "payload",
    [
        {"full_name": "New Name", "role": "owner"},
        {"full_name": "New Name", "email": "changed@retrochibi.in"},
        {"full_name": "A"},
        {"full_name": "   "},
        {},
    ],
)
async def test_patch_me_rejects_anything_but_a_valid_full_name(
    auth_client: AsyncClient,
    owner_key: LocalKey,
    repository: FakeProfileRepository,
    payload: dict[str, str],
) -> None:
    response = await auth_client.patch(
        "/me",
        headers=_bearer(make_token(owner_key)),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert repository.updates == []


async def test_patch_me_requires_authentication(auth_client: AsyncClient) -> None:
    response = await auth_client.patch("/me", json={"full_name": "New Name"})

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


def test_owner_guard_and_permission_helpers() -> None:
    owner = CurrentUser(
        id=OWNER_ID,
        email="owner@retrochibi.in",
        full_name="Owner",
        role="owner",
        is_active=True,
    )
    staff = replace(owner, id=STAFF_ID, role="staff")

    assert permissions_for("owner") == list(OWNER_PERMISSIONS)
    assert permissions_for("staff") == list(STAFF_PERMISSIONS)
    assert permissions_for("unknown") == []
    assert require_owner(owner) is owner
    assert has_permission(owner, "products.cost") is True
    assert has_permission(staff, "products.cost") is False

    with pytest.raises(ApiError) as forbidden:
        require_owner(staff)
    assert forbidden.value.code == "FORBIDDEN"

    with pytest.raises(ApiError) as missing_permission:
        require_permission(staff, "reports.view")
    assert missing_permission.value.code == "FORBIDDEN"


async def test_jwks_fetch_failure_is_service_unavailable(owner_key: LocalKey) -> None:
    async def failing_fetcher(url: str) -> dict[str, Any]:
        raise RuntimeError("network down")

    cache = JwksCache(
        JWKS_URL,
        fetcher=failing_fetcher,
        min_refresh_interval_seconds=0.0,
    )

    with pytest.raises(ApiError) as unavailable:
        await verify_access_token(
            make_token(owner_key),
            cache=cache,
            issuer=ISSUER,
            audience=AUDIENCE,
            leeway_seconds=30,
        )
    assert unavailable.value.code == "SERVICE_UNAVAILABLE"
