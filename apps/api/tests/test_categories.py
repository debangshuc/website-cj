"""BE-CAT-01 category API tests: owner-only guards, CRUD, counts and in-use rules.

Runs against the in-memory repository in `categories_support`; no database or network.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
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
from tests.catalog_support import FakeProductRepository, FakeSession, make_product
from tests.categories_support import (
    ACCESSORIES_ID,
    APPAREL_ID,
    HOME_ID,
    INACTIVE_ID,
    STATIONERY_ID,
    FakeCategoryRepository,
    make_category,
)

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.dependencies import (
    get_catalog_repository,
    get_category_repository,
)
from app.modules.identity.dependencies import get_profile_repository


@dataclass
class CategoryState:
    categories: FakeCategoryRepository
    products: FakeProductRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def category_key() -> LocalKey:
    return generate_rsa_key("category-key")


@pytest.fixture
def category_state() -> CategoryState:
    return CategoryState(
        categories=FakeCategoryRepository(),
        products=FakeProductRepository(),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def category_app(category_key: LocalKey, category_state: CategoryState) -> FastAPI:
    settings = Settings(
        _env_file=None,
        app_env="test",
        log_level="warning",
        cors_origins="http://localhost:3000",
        supabase_url="https://test-project.supabase.co",
    )
    application = create_app(settings)
    application.state.jwks_cache = JwksCache(
        JWKS_URL,
        fetcher=FakeJwks(category_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: category_state.session
    application.dependency_overrides[get_category_repository] = lambda: category_state.categories
    application.dependency_overrides[get_catalog_repository] = lambda: category_state.products
    application.dependency_overrides[get_profile_repository] = lambda: category_state.profiles
    return application


@pytest.fixture
async def client(category_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=category_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(repository: FakeCategoryRepository) -> None:
    repository.categories[APPAREL_ID] = make_category(
        name="Apparel",
        description="Tees and hoodies",
        product_count=18,
        category_id=APPAREL_ID,
    )
    repository.categories[ACCESSORIES_ID] = make_category(
        name="Accessories",
        description="Bags, pins and small goods",
        product_count=24,
        category_id=ACCESSORIES_ID,
    )
    repository.categories[STATIONERY_ID] = make_category(
        name="Stationery",
        description="Notebooks and pens",
        product_count=0,
        category_id=STATIONERY_ID,
    )
    repository.categories[HOME_ID] = make_category(
        name="Home",
        description="Mugs and decor",
        product_count=9,
        category_id=HOME_ID,
    )
    repository.categories[INACTIVE_ID] = make_category(
        name="Vintage",
        description="Retired lines",
        is_active=False,
        category_id=INACTIVE_ID,
    )


def _activity_actions(state: CategoryState) -> list[str]:
    return [str(entry["action"]) for entry in state.session.activity]


async def test_owner_lists_active_categories_with_counts(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.get("/categories", headers=_auth(category_key))

    assert response.status_code == 200
    body = response.json()
    assert [row["name"] for row in body["data"]] == [
        "Accessories",
        "Apparel",
        "Home",
        "Stationery",
    ]
    assert [row["product_count"] for row in body["data"]] == [24, 18, 9, 0]
    assert all(row["is_active"] for row in body["data"])
    assert "meta" not in body


async def test_owner_includes_inactive_categories_on_request(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.get(
        "/categories?include_inactive=true",
        headers=_auth(category_key),
    )

    assert response.status_code == 200
    names = [row["name"] for row in response.json()["data"]]
    assert "Vintage" in names
    assert len(names) == 5


async def test_owner_creates_category_with_activity(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    response = await client.post(
        "/categories",
        headers=_auth(category_key),
        json={"name": "  Pins  ", "description": "  Enamel pins  "},
    )

    assert response.status_code == 201
    body = response.json()["data"]
    assert body["name"] == "Pins"
    assert body["description"] == "Enamel pins"
    assert body["is_active"] is True
    assert body["product_count"] == 0
    assert _activity_actions(category_state) == ["category.created"]
    assert category_state.session.commits == 1
    entry = category_state.session.activity[0]
    assert entry["entity_type"] == "category"
    assert str(entry["entity_id"]) == body["id"]


async def test_duplicate_create_is_case_insensitive(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        "/categories",
        headers=_auth(category_key),
        json={"name": "apparel"},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "DUPLICATE_CATEGORY"
    assert _activity_actions(category_state) == []
    assert category_state.session.commits == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 61},
        {"name": "Valid", "description": "d" * 301},
        {"name": "Valid", "unexpected": True},
    ],
)
async def test_create_validation_errors(
    client: AsyncClient,
    category_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    response = await client.post(
        "/categories",
        headers=_auth(category_key),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_owner_updates_name_and_description(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.patch(
        f"/categories/{APPAREL_ID}",
        headers=_auth(category_key),
        json={"name": "Clothing", "description": None},
    )

    assert response.status_code == 200
    body = response.json()["data"]
    assert body["name"] == "Clothing"
    assert body["description"] is None
    assert body["product_count"] == 18
    assert _activity_actions(category_state) == ["category.updated"]
    assert '"description"' in str(category_state.session.activity[0]["metadata"])


async def test_update_allows_same_name_with_different_case(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.patch(
        f"/categories/{APPAREL_ID}",
        headers=_auth(category_key),
        json={"name": "apparel"},
    )

    assert response.status_code == 200
    assert response.json()["data"]["name"] == "apparel"


async def test_update_to_another_category_name_is_duplicate(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.patch(
        f"/categories/{STATIONERY_ID}",
        headers=_auth(category_key),
        json={"name": "accessories"},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "DUPLICATE_CATEGORY"
    assert category_state.categories.categories[STATIONERY_ID].name == "Stationery"
    assert _activity_actions(category_state) == []


@pytest.mark.parametrize(
    "payload",
    [{}, {"name": None}, {"unexpected": True}],
)
async def test_update_requires_an_editable_field(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
    payload: dict[str, Any],
) -> None:
    _seed(category_state.categories)

    response = await client.patch(
        f"/categories/{APPAREL_ID}",
        headers=_auth(category_key),
        json=payload,
    )

    assert response.status_code == 422


async def test_update_unknown_category_returns_404(
    client: AsyncClient,
    category_key: LocalKey,
) -> None:
    response = await client.patch(
        "/categories/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9",
        headers=_auth(category_key),
        json={"name": "Missing"},
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_deactivate_blocked_while_active_products_reference_category(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        f"/categories/{ACCESSORIES_ID}/deactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 409
    error = _error(response)
    assert error["code"] == "CATEGORY_IN_USE"
    assert error["details"]["product_count"] == 24
    assert category_state.categories.categories[ACCESSORIES_ID].is_active is True
    assert _activity_actions(category_state) == []
    assert category_state.session.commits == 0


async def test_deactivate_succeeds_for_unused_category(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        f"/categories/{STATIONERY_ID}/deactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 200
    body = response.json()["data"]
    assert body["is_active"] is False
    assert _activity_actions(category_state) == ["category.deactivated"]
    assert category_state.session.commits == 1


async def test_deactivate_already_inactive_is_a_noop(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        f"/categories/{INACTIVE_ID}/deactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is False
    assert _activity_actions(category_state) == []
    assert category_state.session.commits == 0


async def test_reactivate_category(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        f"/categories/{INACTIVE_ID}/reactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is True
    assert _activity_actions(category_state) == ["category.reactivated"]

    listed = await client.get("/categories", headers=_auth(category_key))
    assert "Vintage" in [row["name"] for row in listed.json()["data"]]


async def test_reactivate_active_category_is_a_noop(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)

    response = await client.post(
        f"/categories/{HOME_ID}/reactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 200
    assert _activity_actions(category_state) == []
    assert category_state.session.commits == 0


async def test_deactivate_unknown_category_returns_404(
    client: AsyncClient,
    category_key: LocalKey,
) -> None:
    response = await client.post(
        "/categories/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9/deactivate",
        headers=_auth(category_key),
    )

    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_staff_is_denied_every_category_endpoint(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)
    headers = _auth(category_key, role="staff")
    category_id = str(APPAREL_ID)

    calls = [
        await client.get("/categories", headers=headers),
        await client.post("/categories", headers=headers, json={"name": "Staff Picks"}),
        await client.patch(
            f"/categories/{category_id}",
            headers=headers,
            json={"name": "Staff Picks"},
        ),
        await client.post(f"/categories/{category_id}/deactivate", headers=headers),
        await client.post(f"/categories/{category_id}/reactivate", headers=headers),
    ]

    for response in calls:
        assert response.status_code == 403
        assert _error(response)["code"] == "FORBIDDEN"
    assert _activity_actions(category_state) == []
    assert category_state.session.commits == 0


async def test_anonymous_request_is_unauthenticated(client: AsyncClient) -> None:
    response = await client.get("/categories")

    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


async def test_inactive_category_stays_on_products(
    client: AsyncClient,
    category_key: LocalKey,
    category_state: CategoryState,
) -> None:
    _seed(category_state.categories)
    product = make_product(
        name="Chibi Tote Bag",
        sku="SKU-000042",
        category_id=ACCESSORIES_ID,
        stock_quantity=4,
    )
    category_state.products.products[product.id] = product

    deactivated = await client.post(
        f"/categories/{ACCESSORIES_ID}/deactivate",
        headers=_auth(category_key),
    )
    assert deactivated.status_code == 409  # Accessories is seeded with active products

    category_state.categories.set_product_count(ACCESSORIES_ID, 0)
    deactivated = await client.post(
        f"/categories/{ACCESSORIES_ID}/deactivate",
        headers=_auth(category_key),
    )
    assert deactivated.status_code == 200

    detail = await client.get(f"/products/{product.id}", headers=_auth(category_key))
    assert detail.status_code == 200
    assert detail.json()["data"]["category"] == {
        "id": str(ACCESSORIES_ID),
        "name": "Accessories",
    }
