"""BE-ADM-02 users backend tests.

The Supabase Auth admin adapter and profile repository are in-memory fakes; the
tests exercise the real FastAPI routes, auth verification and service guards
without a database, network, hosted project or admin key.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import IntegrityError
from tests.auth_support import (
    JWKS_URL,
    OWNER_ID,
    STAFF_ID,
    FakeJwks,
    FakeProfileRepository,
    LocalKey,
    generate_rsa_key,
    make_token,
    owner_profile,
    staff_profile,
)
from tests.users_support import (
    INACTIVE_ID,
    INVITED_ID,
    NEW_INVITE_ID,
    SECOND_OWNER_ID,
    FakeSupabaseAdmin,
    FakeUserRepository,
    default_user_records,
    second_owner_record,
)

from app.core.auth import JwksCache
from app.core.config import Settings
from app.main import create_app
from app.modules.admin.dependencies import get_supabase_admin, get_user_repository
from app.modules.admin.supabase_admin import (
    SupabaseAdminError,
    SupabaseAdminNotConfiguredError,
)
from app.modules.identity.dependencies import get_profile_repository


@pytest.fixture(scope="module")
def owner_key() -> LocalKey:
    return generate_rsa_key("users-test-key")


@pytest.fixture(scope="module")
def jwks(owner_key: LocalKey) -> FakeJwks:
    return FakeJwks(owner_key)


@pytest.fixture
def users_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
    )


@pytest.fixture
def identity_repository() -> FakeProfileRepository:
    return FakeProfileRepository(owner_profile(), staff_profile())


@pytest.fixture
def user_repository(identity_repository: FakeProfileRepository) -> FakeUserRepository:
    return FakeUserRepository(default_user_records(), profiles=identity_repository)


@pytest.fixture
def admin() -> FakeSupabaseAdmin:
    return FakeSupabaseAdmin()


@pytest.fixture
def users_app(
    users_settings: Settings,
    jwks: FakeJwks,
    identity_repository: FakeProfileRepository,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
) -> FastAPI:
    application = create_app(users_settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=jwks,
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_profile_repository] = lambda: identity_repository
    application.dependency_overrides[get_user_repository] = lambda: user_repository
    application.dependency_overrides[get_supabase_admin] = lambda: admin
    return application


@pytest.fixture
async def users_client(users_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=users_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


def _owner_headers(key: LocalKey) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(key, sub=OWNER_ID, role='owner')}"}


def _staff_headers(key: LocalKey) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(key, sub=STAFF_ID, role='staff')}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _actions(repository: FakeUserRepository) -> list[str]:
    return [entry.action for entry in repository.activities]


async def test_owner_lists_users_with_derived_status(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await users_client.get("/users", headers=_owner_headers(owner_key))

    assert response.status_code == 200
    users = response.json()["data"]
    by_email = {user["email"]: user for user in users}
    assert by_email["owner@retrochibi.in"]["status"] == "active"
    assert by_email["staff@retrochibi.in"]["status"] == "active"
    assert by_email["invited@retrochibi.in"]["status"] == "invited"
    assert by_email["inactive@retrochibi.in"]["status"] == "inactive"
    assert set(users[0]) == {
        "id",
        "email",
        "full_name",
        "role",
        "status",
        "created_at",
        "last_seen_at",
    }
    assert "password" not in response.text
    assert "token" not in response.text


async def test_staff_listing_is_forbidden(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await users_client.get("/users", headers=_staff_headers(owner_key))

    assert response.status_code == 403
    assert _error(response)["code"] == "FORBIDDEN"


async def test_listing_requires_authentication(users_client: AsyncClient) -> None:
    response = await users_client.get("/users")

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


async def test_owner_invites_a_user(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json={
            "email": "New.Person@RetroChibi.in",
            "full_name": "  New Person  ",
            "role": "staff",
        },
    )

    assert response.status_code == 201
    data = response.json()["data"]
    assert data["id"] == str(NEW_INVITE_ID)
    assert data["email"] == "new.person@retrochibi.in"
    assert data["full_name"] == "New Person"
    assert data["role"] == "staff"
    assert data["status"] == "invited"
    assert admin.invite_calls == [
        {
            "email": "new.person@retrochibi.in",
            "full_name": "New Person",
            "role": "staff",
        }
    ]
    assert user_repository.records[NEW_INVITE_ID].activated_at is None
    assert _actions(user_repository) == ["user.invited"]
    assert user_repository.activities[0].metadata == {
        "email": "new.person@retrochibi.in",
        "role": "staff",
    }
    assert "password" not in response.text
    assert "service_role" not in response.text


async def test_owner_can_invite_another_owner(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json={
            "email": "second-owner@retrochibi.in",
            "full_name": "Second Owner",
            "role": "owner",
        },
    )

    assert response.status_code == 201
    assert response.json()["data"]["role"] == "owner"
    assert admin.invite_calls[0]["role"] == "owner"


async def test_duplicate_email_is_rejected_before_invite(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json={
            "email": "Staff@RetroChibi.in",
            "full_name": "Another Staff",
            "role": "staff",
        },
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "USER_EXISTS"
    assert admin.invite_calls == []


async def test_supabase_duplicate_error_maps_to_user_exists(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    admin.invite_error = SupabaseAdminError(422, "User already registered")

    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json={
            "email": "ghost@retrochibi.in",
            "full_name": "Ghost User",
            "role": "staff",
        },
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "USER_EXISTS"


async def test_unconfigured_admin_maps_to_service_unavailable(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    admin.invite_error = SupabaseAdminNotConfiguredError()

    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json={
            "email": "ghost@retrochibi.in",
            "full_name": "Ghost User",
            "role": "staff",
        },
    )

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"


@pytest.mark.parametrize(
    "payload",
    [
        {"email": "not-an-email", "full_name": "Valid Name", "role": "staff"},
        {"email": "ok@retrochibi.in", "full_name": "X", "role": "staff"},
        {"email": "ok@retrochibi.in", "full_name": "Valid Name", "role": "admin"},
        {
            "email": "ok@retrochibi.in",
            "full_name": "Valid Name",
            "role": "staff",
            "is_active": True,
        },
    ],
)
async def test_invite_validation(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    response = await users_client.post(
        "/users/invite",
        headers=_owner_headers(owner_key),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert admin.invite_calls == []


async def test_staff_cannot_invite(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        "/users/invite",
        headers=_staff_headers(owner_key),
        json={
            "email": "new@retrochibi.in",
            "full_name": "New Person",
            "role": "staff",
        },
    )

    assert response.status_code == 403
    assert admin.invite_calls == []


async def test_owner_promotes_staff(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "owner"},
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["role"] == "owner"
    assert user_repository.records[STAFF_ID].role == "owner"
    assert _actions(user_repository) == ["user.role_changed"]
    assert user_repository.activities[0].metadata == {
        "email": "staff@retrochibi.in",
        "old_role": "staff",
        "new_role": "owner",
    }


async def test_promoted_staff_is_owner_on_the_next_request(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    promote = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "owner"},
    )
    assert promote.status_code == 200

    response = await users_client.get("/users", headers=_staff_headers(owner_key))

    assert response.status_code == 200


async def test_owner_cannot_demote_self(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{OWNER_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "staff"},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "CANNOT_CHANGE_OWN_ROLE"
    assert user_repository.records[OWNER_ID].role == "owner"
    assert user_repository.activities == []


async def test_sole_owner_cannot_deactivate_self(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{OWNER_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": False},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "LAST_OWNER"
    assert user_repository.records[OWNER_ID].is_active is True
    assert user_repository.activities == []


async def test_owner_cannot_deactivate_self_even_with_another_owner(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    user_repository.records[SECOND_OWNER_ID] = second_owner_record()

    response = await users_client.patch(
        f"/users/{OWNER_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": False},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "CANNOT_CHANGE_OWN_ROLE"
    assert user_repository.records[OWNER_ID].is_active is True


async def test_owner_deactivates_staff_and_bans_auth(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": False},
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["status"] == "inactive"
    assert user_repository.records[STAFF_ID].is_active is False
    assert admin.ban_calls == [(STAFF_ID, True)]
    assert _actions(user_repository) == ["user.deactivated"]


async def test_deactivated_user_is_rejected_on_the_next_request(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    deactivate = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": False},
    )
    assert deactivate.status_code == 200

    response = await users_client.get("/users", headers=_staff_headers(owner_key))

    assert response.status_code == 403
    assert _error(response)["code"] == "ACCOUNT_INACTIVE"


async def test_owner_reactivates_inactive_user_and_unbans_auth(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{INACTIVE_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": True},
    )

    assert response.status_code == 200
    assert response.json()["data"]["status"] == "active"
    assert user_repository.records[INACTIVE_ID].is_active is True
    assert admin.ban_calls == [(INACTIVE_ID, False)]
    assert _actions(user_repository) == ["user.reactivated"]


async def test_combined_role_and_status_change_writes_both_activities(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "owner", "is_active": False},
    )

    assert response.status_code == 200
    assert response.json()["data"]["role"] == "owner"
    assert response.json()["data"]["status"] == "inactive"
    assert _actions(user_repository) == ["user.role_changed", "user.deactivated"]
    assert admin.ban_calls == [(STAFF_ID, True)]


async def test_noop_patch_writes_no_activity(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "staff", "is_active": True},
    )

    assert response.status_code == 200
    assert user_repository.activities == []
    assert admin.ban_calls == []


async def test_patch_unknown_user_returns_404(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{uuid4()}",
        headers=_owner_headers(owner_key),
        json={"role": "owner"},
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"role": "admin"},
        {"role": "staff", "email": "other@retrochibi.in"},
        {"is_active": "yes"},
    ],
)
async def test_patch_validation(
    users_client: AsyncClient,
    owner_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_staff_cannot_patch_users(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_staff_headers(owner_key),
        json={"role": "owner"},
    )

    assert response.status_code == 403
    assert user_repository.records[STAFF_ID].role == "staff"


async def test_ban_failure_is_reported_after_profile_update(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    admin.ban_error = SupabaseAdminError(503, "Auth is unavailable")

    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"is_active": False},
    )

    assert response.status_code == 503
    assert _error(response)["code"] == "SERVICE_UNAVAILABLE"
    assert user_repository.records[STAFF_ID].is_active is False
    assert _actions(user_repository) == ["user.deactivated"]


async def test_db_last_owner_trigger_maps_to_conflict(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    owner_key: LocalKey,
) -> None:
    user_repository.apply_error = IntegrityError(
        "update public.profiles",
        {},
        Exception("At least one active owner must exist"),
    )

    response = await users_client.patch(
        f"/users/{STAFF_ID}",
        headers=_owner_headers(owner_key),
        json={"role": "owner"},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "LAST_OWNER"
    assert user_repository.records[STAFF_ID].role == "staff"


async def test_owner_resends_a_pending_invite(
    users_client: AsyncClient,
    user_repository: FakeUserRepository,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    before = user_repository.records[INVITED_ID].invited_at

    response = await users_client.post(
        f"/users/{INVITED_ID}/resend-invite",
        headers=_owner_headers(owner_key),
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["status"] == "invited"
    after = user_repository.records[INVITED_ID].invited_at
    assert before is not None and after is not None and after > before
    assert admin.resend_calls == ["invited@retrochibi.in"]
    assert _actions(user_repository) == ["user.invite_resent"]


@pytest.mark.parametrize("user_id", [STAFF_ID, INACTIVE_ID])
async def test_resend_is_rejected_for_non_pending_users(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
    user_id: Any,
) -> None:
    response = await users_client.post(
        f"/users/{user_id}/resend-invite",
        headers=_owner_headers(owner_key),
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "INVITE_NOT_PENDING"
    assert admin.resend_calls == []


async def test_resend_unknown_user_returns_404(
    users_client: AsyncClient,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        f"/users/{uuid4()}/resend-invite",
        headers=_owner_headers(owner_key),
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_resend_missing_auth_user_maps_to_404(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    admin.resend_error = SupabaseAdminError(404, "User not found")

    response = await users_client.post(
        f"/users/{INVITED_ID}/resend-invite",
        headers=_owner_headers(owner_key),
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_resend_confirmed_auth_user_maps_to_not_pending(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    admin.resend_error = SupabaseAdminError(422, "User already registered")

    response = await users_client.post(
        f"/users/{INVITED_ID}/resend-invite",
        headers=_owner_headers(owner_key),
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "INVITE_NOT_PENDING"


async def test_staff_cannot_resend(
    users_client: AsyncClient,
    admin: FakeSupabaseAdmin,
    owner_key: LocalKey,
) -> None:
    response = await users_client.post(
        f"/users/{INVITED_ID}/resend-invite",
        headers=_staff_headers(owner_key),
    )

    assert response.status_code == 403
    assert admin.resend_calls == []
