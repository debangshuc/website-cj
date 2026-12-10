"""BE-CAT-02 product API tests: roles, redaction, CRUD, archive rules, search/paging.

Runs against the in-memory repository in `catalog_support`; no database or network.
"""

from __future__ import annotations

import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from uuid import uuid4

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
from tests.catalog_support import (
    ACCESSORIES_ID,
    APPAREL_ID,
    BASE_TIME,
    STATIONERY_ID,
    FakeProductRepository,
    FakeSession,
    make_product,
)

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.dependencies import get_catalog_repository
from app.modules.catalog.models import ProductRecord
from app.modules.identity.dependencies import get_profile_repository

SKU_PATTERN = re.compile(r"^SKU-\d{6}$")


@dataclass
class CatalogState:
    repository: FakeProductRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def catalog_key() -> LocalKey:
    return generate_rsa_key("catalog-key")


@pytest.fixture
def catalog_state() -> CatalogState:
    return CatalogState(
        repository=FakeProductRepository(),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def catalog_app(catalog_key: LocalKey, catalog_state: CatalogState) -> FastAPI:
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
        fetcher=FakeJwks(catalog_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: catalog_state.session
    application.dependency_overrides[get_catalog_repository] = lambda: catalog_state.repository
    application.dependency_overrides[get_profile_repository] = lambda: catalog_state.profiles
    return application


@pytest.fixture
async def client(catalog_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=catalog_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _seed(repository: FakeProductRepository) -> dict[str, ProductRecord]:
    tote = make_product(
        name="Chibi Tote Bag",
        sku="SKU-000003",
        description="Heavy cotton tote",
        stock_quantity=42,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    pin = make_product(
        name="Chibi Enamel Pin",
        sku="SKU-000004",
        stock_quantity=3,
        low_stock_threshold=5,
    )
    notebook = make_product(
        name="Dot Grid Notebook",
        sku="SKU-000005",
        category_id=STATIONERY_ID,
        stock_quantity=0,
        purchase_price_paise=5_000,
        selling_price_paise=12_000,
    )
    archived = make_product(
        name="Retired Tee",
        sku="SKU-000006",
        category_id=APPAREL_ID,
        stock_quantity=0,
        is_active=False,
    )
    for product in (tote, pin, notebook, archived):
        repository.products[product.id] = product
    return {"tote": tote, "pin": pin, "notebook": notebook, "archived": archived}


# ---------------------------------------------------------------------------
# Read + redaction
# ---------------------------------------------------------------------------


async def test_owner_list_includes_cost_summary_and_inventory_value(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)

    response = await client.get("/products", headers=_auth(catalog_key))

    assert response.status_code == 200
    body = response.json()
    assert len(body["data"]) == 3
    assert body["meta"] == {"page": 1, "page_size": 25, "total": 3, "total_pages": 1}
    assert body["summary"] == {
        "total_products": 3,
        "in_stock": 1,
        "low_stock": 1,
        "out_of_stock": 1,
        "inventory_value_paise": 810_000,
    }

    tote = next(item for item in body["data"] if item["sku"] == "SKU-000003")
    assert tote["purchase_price_paise"] == 18_000
    assert tote["inventory_value_paise"] == 756_000
    assert tote["profit_margin_pct"] == 54.89
    assert tote["stock_status"] == "in"
    assert tote["category"] == {"id": str(ACCESSORIES_ID), "name": "Accessories"}


async def test_staff_list_omits_every_cost_field(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)

    response = await client.get("/products", headers=_auth(catalog_key, "staff"))

    assert response.status_code == 200
    body = response.json()
    assert len(body["data"]) == 3
    assert "inventory_value_paise" not in body["summary"]
    for item in body["data"]:
        assert "purchase_price_paise" not in item
        assert "inventory_value_paise" not in item
        assert "profit_margin_pct" not in item


async def test_staff_ignores_include_archived_and_cannot_filter_archived(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)

    ignored = await client.get(
        "/products",
        params={"include_archived": "true"},
        headers=_auth(catalog_key, "staff"),
    )
    assert ignored.status_code == 200
    assert all(item["is_active"] for item in ignored.json()["data"])

    denied = await client.get(
        "/products",
        params={"stock": "archived"},
        headers=_auth(catalog_key, "staff"),
    )
    assert denied.status_code == 422
    assert _error(denied)["code"] == "INVALID_FILTER"


async def test_owner_can_list_archived_products(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)

    included = await client.get(
        "/products",
        params={"include_archived": "true"},
        headers=_auth(catalog_key),
    )
    assert included.status_code == 200
    assert {item["sku"] for item in included.json()["data"]} == {
        "SKU-000003",
        "SKU-000004",
        "SKU-000005",
        "SKU-000006",
    }

    archived_only = await client.get(
        "/products",
        params={"stock": "archived"},
        headers=_auth(catalog_key),
    )
    assert archived_only.status_code == 200
    data = archived_only.json()["data"]
    assert [item["sku"] for item in data] == ["SKU-000006"]
    assert data[0]["stock_status"] == "archived"


async def test_detail_redaction_and_archived_direct_link(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    products = _seed(catalog_state.repository)

    owner = await client.get(
        f"/products/{products['tote'].id}",
        headers=_auth(catalog_key),
    )
    assert owner.status_code == 200
    assert owner.json()["data"]["purchase_price_paise"] == 18_000

    staff = await client.get(
        f"/products/{products['tote'].id}",
        headers=_auth(catalog_key, "staff"),
    )
    assert staff.status_code == 200
    data = staff.json()["data"]
    assert "purchase_price_paise" not in data
    assert "inventory_value_paise" not in data
    assert "profit_margin_pct" not in data

    archived_staff = await client.get(
        f"/products/{products['archived'].id}",
        headers=_auth(catalog_key, "staff"),
    )
    assert archived_staff.status_code == 200
    assert archived_staff.json()["data"]["is_active"] is False
    assert "purchase_price_paise" not in archived_staff.json()["data"]


async def test_missing_product_returns_not_found(
    client: AsyncClient,
    catalog_key: LocalKey,
) -> None:
    response = await client.get(f"/products/{uuid4()}", headers=_auth(catalog_key))
    assert response.status_code == 404
    assert _error(response)["code"] == "NOT_FOUND"


async def test_summary_and_price_edge_cases(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    free = make_product(
        name="Free Sample",
        sku="SKU-000010",
        selling_price_paise=0,
        purchase_price_paise=1_000,
        stock_quantity=2,
        low_stock_threshold=0,
    )
    catalog_state.repository.products[free.id] = free

    response = await client.get("/products", headers=_auth(catalog_key))

    assert response.status_code == 200
    item = response.json()["data"][0]
    assert item["profit_margin_pct"] is None
    assert item["stock_status"] == "in"  # threshold 0 never triggers low stock
    assert item["inventory_value_paise"] == 2_000


# ---------------------------------------------------------------------------
# Search, filters, sort, pagination
# ---------------------------------------------------------------------------


async def test_search_matches_name_and_sku_and_treats_wildcards_literally(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)
    percent = make_product(name="100% Cotton Tee", sku="SKU-000020", category_id=APPAREL_ID)
    underscore = make_product(name="Under_score Tee", sku="SKU-000021", category_id=APPAREL_ID)
    catalog_state.repository.products[percent.id] = percent
    catalog_state.repository.products[underscore.id] = underscore

    by_name = await client.get("/products", params={"q": "tote"}, headers=_auth(catalog_key))
    assert [item["sku"] for item in by_name.json()["data"]] == ["SKU-000003"]

    by_sku = await client.get("/products", params={"q": "sku-000004"}, headers=_auth(catalog_key))
    assert [item["sku"] for item in by_sku.json()["data"]] == ["SKU-000004"]

    literal_percent = await client.get("/products", params={"q": "%"}, headers=_auth(catalog_key))
    assert [item["sku"] for item in literal_percent.json()["data"]] == ["SKU-000020"]

    literal_underscore = await client.get(
        "/products", params={"q": "_"}, headers=_auth(catalog_key)
    )
    assert [item["sku"] for item in literal_underscore.json()["data"]] == ["SKU-000021"]


async def test_category_stock_filters_and_sort(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    _seed(catalog_state.repository)

    stationery = await client.get(
        "/products",
        params={"category": str(STATIONERY_ID)},
        headers=_auth(catalog_key),
    )
    assert [item["sku"] for item in stationery.json()["data"]] == ["SKU-000005"]

    low = await client.get("/products", params={"stock": "low"}, headers=_auth(catalog_key))
    assert [item["sku"] for item in low.json()["data"]] == ["SKU-000004"]

    out = await client.get("/products", params={"stock": "out"}, headers=_auth(catalog_key))
    assert [item["sku"] for item in out.json()["data"]] == ["SKU-000005"]

    by_stock = await client.get(
        "/products", params={"sort": "stock_desc"}, headers=_auth(catalog_key)
    )
    stocks = [item["stock_quantity"] for item in by_stock.json()["data"]]
    assert stocks == sorted(stocks, reverse=True)

    by_price = await client.get(
        "/products", params={"sort": "price_asc"}, headers=_auth(catalog_key)
    )
    prices = [item["selling_price_paise"] for item in by_price.json()["data"]]
    assert prices == sorted(prices)


async def test_pagination_metadata_and_out_of_range_page(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    for index in range(1, 13):
        product = make_product(
            name=f"Product {index:02d}",
            sku=f"SKU-{index:06d}",
            stock_quantity=index,
        )
        catalog_state.repository.products[product.id] = product

    page_two = await client.get(
        "/products",
        params={"page": 2, "page_size": 10},
        headers=_auth(catalog_key),
    )
    assert page_two.status_code == 200
    body = page_two.json()
    assert len(body["data"]) == 2
    assert body["meta"] == {"page": 2, "page_size": 10, "total": 12, "total_pages": 2}

    out_of_range = await client.get(
        "/products",
        params={"page": 9, "page_size": 10},
        headers=_auth(catalog_key),
    )
    assert out_of_range.status_code == 200
    assert out_of_range.json()["data"] == []
    assert out_of_range.json()["meta"]["total"] == 12


async def test_invalid_sort_filter_and_page_size(
    client: AsyncClient,
    catalog_key: LocalKey,
) -> None:
    bad_sort = await client.get(
        "/products", params={"sort": "cost_desc"}, headers=_auth(catalog_key)
    )
    assert bad_sort.status_code == 422
    assert _error(bad_sort)["code"] == "INVALID_SORT"

    bad_filter = await client.get(
        "/products", params={"stock": "reserved"}, headers=_auth(catalog_key)
    )
    assert bad_filter.status_code == 422
    assert _error(bad_filter)["code"] == "INVALID_FILTER"

    bad_size = await client.get("/products", params={"page_size": 20}, headers=_auth(catalog_key))
    assert bad_size.status_code == 422
    assert _error(bad_size)["code"] == "VALIDATION_ERROR"

    too_long = await client.get("/products", params={"q": "x" * 101}, headers=_auth(catalog_key))
    assert too_long.status_code == 422
    assert _error(too_long)["code"] == "VALIDATION_ERROR"
    assert _error(too_long)["message"] == "Search is too long."


# ---------------------------------------------------------------------------
# Create
# ---------------------------------------------------------------------------


def _create_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "name": "Chibi Tote Bag",
        "category_id": str(ACCESSORIES_ID),
        "purchase_price_paise": 18_000,
        "selling_price_paise": 39_900,
    }
    payload.update(overrides)
    return payload


async def test_owner_creates_product_with_opening_stock_movement_and_activity(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    response = await client.post(
        "/products",
        json=_create_payload(
            sku="SKU-000003",
            opening_stock=10,
            opening_note="Opening count",
            low_stock_threshold=5,
        ),
        headers=_auth(catalog_key),
    )

    assert response.status_code == 201
    data = response.json()["data"]
    assert data["sku"] == "SKU-000003"
    assert data["stock_quantity"] == 10
    assert data["stock_status"] == "in"
    assert data["is_active"] is True

    movement = catalog_state.repository.movements[0]
    assert movement["movement_type"] == "stock_in"
    assert movement["quantity"] == 10
    assert movement["balance_after"] == 10
    assert movement["unit_cost_paise"] == 18_000
    assert movement["note"] == "Opening count"
    assert movement["actor_id"] == OWNER_ID

    assert catalog_state.session.commits == 1
    assert [entry["action"] for entry in catalog_state.session.activity] == ["product.created"]
    assert '"opening_stock": 10' in catalog_state.session.activity[0]["metadata"]


async def test_opening_stock_zero_writes_no_movement(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    response = await client.post(
        "/products",
        json=_create_payload(),
        headers=_auth(catalog_key),
    )

    assert response.status_code == 201
    assert response.json()["data"]["stock_quantity"] == 0
    assert catalog_state.repository.movements == []


async def test_auto_sku_and_collision_retry(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    first = await client.post("/products", json=_create_payload(), headers=_auth(catalog_key))
    second = await client.post(
        "/products",
        json=_create_payload(name="Second Product"),
        headers=_auth(catalog_key),
    )

    assert first.status_code == 201
    assert second.status_code == 201
    assert SKU_PATTERN.fullmatch(first.json()["data"]["sku"])
    assert first.json()["data"]["sku"] != second.json()["data"]["sku"]

    existing = make_product(name="Existing", sku="SKU-000001")
    catalog_state.repository.products[existing.id] = existing
    catalog_state.repository.next_sku_number = 1

    retried = await client.post(
        "/products",
        json=_create_payload(name="Retry Product"),
        headers=_auth(catalog_key),
    )
    assert retried.status_code == 201
    assert retried.json()["data"]["sku"] == "SKU-000003"


async def test_duplicate_sku_is_case_insensitive(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    existing = make_product(name="Existing", sku="SKU-000001")
    catalog_state.repository.products[existing.id] = existing

    response = await client.post(
        "/products",
        json=_create_payload(sku="sku-000001"),
        headers=_auth(catalog_key),
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "DUPLICATE_SKU"
    assert len(catalog_state.repository.products) == 1


async def test_create_uses_business_default_threshold(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    catalog_state.repository.default_low_stock_threshold_value = 7

    response = await client.post("/products", json=_create_payload(), headers=_auth(catalog_key))

    assert response.status_code == 201
    assert response.json()["data"]["low_stock_threshold"] == 7


async def test_staff_cannot_create(client: AsyncClient, catalog_key: LocalKey) -> None:
    response = await client.post(
        "/products", json=_create_payload(), headers=_auth(catalog_key, "staff")
    )
    assert response.status_code == 403
    assert _error(response)["code"] == "FORBIDDEN"


@pytest.mark.parametrize(
    "overrides",
    [
        {"name": " A "},
        {"purchase_price_paise": "18000"},
        {"selling_price_paise": -1},
        {"low_stock_threshold": 100_001},
        {"opening_stock": 1.5},
        {"stock_quantity": 5},
        {"description": "x" * 1001},
        {"opening_note": "x" * 301},
        {"sku": "bad sku"},
    ],
)
async def test_create_validation_errors(
    client: AsyncClient,
    catalog_key: LocalKey,
    overrides: dict[str, Any],
) -> None:
    response = await client.post(
        "/products",
        json=_create_payload(**overrides),
        headers=_auth(catalog_key),
    )
    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_create_requires_an_existing_category(
    client: AsyncClient,
    catalog_key: LocalKey,
) -> None:
    response = await client.post(
        "/products",
        json=_create_payload(category_id=str(uuid4())),
        headers=_auth(catalog_key),
    )
    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"
    assert _error(response)["message"] == "Choose a category."


# ---------------------------------------------------------------------------
# Update, archive, restore, SKU suggestion
# ---------------------------------------------------------------------------


async def test_owner_updates_product_and_activity_records_changed_fields(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    tote = _seed(catalog_state.repository)["tote"]

    response = await client.patch(
        f"/products/{tote.id}",
        json={
            "name": "Chibi Tote Bag XL",
            "purchase_price_paise": 19_000,
            "expected_updated_at": tote.updated_at.isoformat(),
        },
        headers=_auth(catalog_key),
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["name"] == "Chibi Tote Bag XL"
    assert data["purchase_price_paise"] == 19_000
    assert data["stock_quantity"] == 42
    assert data["updated_at"] != tote.updated_at.isoformat()

    entry = catalog_state.session.activity[-1]
    assert entry["action"] == "product.updated"
    assert '"changed_fields"' in entry["metadata"]


async def test_update_rejects_stale_timestamp_and_duplicate_sku(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    products = _seed(catalog_state.repository)
    tote = products["tote"]

    stale = await client.patch(
        f"/products/{tote.id}",
        json={
            "name": "Stale Edit",
            "expected_updated_at": (BASE_TIME - timedelta(minutes=1)).isoformat(),
        },
        headers=_auth(catalog_key),
    )
    assert stale.status_code == 409
    assert _error(stale)["code"] == "PRODUCT_MODIFIED"

    duplicate = await client.patch(
        f"/products/{tote.id}",
        json={
            "sku": "sku-000004",
            "expected_updated_at": tote.updated_at.isoformat(),
        },
        headers=_auth(catalog_key),
    )
    assert duplicate.status_code == 409
    assert _error(duplicate)["code"] == "DUPLICATE_SKU"


async def test_case_only_sku_change_is_allowed(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    tote = _seed(catalog_state.repository)["tote"]

    response = await client.patch(
        f"/products/{tote.id}",
        json={"sku": "sku-000003", "expected_updated_at": tote.updated_at.isoformat()},
        headers=_auth(catalog_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["sku"] == "sku-000003"


@pytest.mark.parametrize(
    "payload",
    [
        {"stock_quantity": 1, "expected_updated_at": BASE_TIME.isoformat()},
        {"expected_updated_at": BASE_TIME.isoformat()},
        {"name": None, "expected_updated_at": BASE_TIME.isoformat()},
        {"name": " A ", "expected_updated_at": BASE_TIME.isoformat()},
        {"purchase_price_paise": "100", "expected_updated_at": BASE_TIME.isoformat()},
        {"name": "Valid", "expected_updated_at": "2026-12-11T09:00:00"},
    ],
)
async def test_update_validation_errors(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    tote = _seed(catalog_state.repository)["tote"]

    response = await client.patch(
        f"/products/{tote.id}",
        json=payload,
        headers=_auth(catalog_key),
    )
    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_staff_cannot_update_archive_or_restore(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    products = _seed(catalog_state.repository)

    update = await client.patch(
        f"/products/{products['tote'].id}",
        json={
            "name": "Staff Edit",
            "expected_updated_at": products["tote"].updated_at.isoformat(),
        },
        headers=_auth(catalog_key, "staff"),
    )
    assert update.status_code == 403

    archive = await client.post(
        f"/products/{products['notebook'].id}/archive",
        headers=_auth(catalog_key, "staff"),
    )
    assert archive.status_code == 403

    restore = await client.post(
        f"/products/{products['archived'].id}/restore",
        headers=_auth(catalog_key, "staff"),
    )
    assert restore.status_code == 403


async def test_archive_blocked_with_stock(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    tote = _seed(catalog_state.repository)["tote"]

    response = await client.post(f"/products/{tote.id}/archive", headers=_auth(catalog_key))

    assert response.status_code == 409
    assert _error(response)["code"] == "PRODUCT_HAS_STOCK"
    assert catalog_state.repository.products[tote.id].is_active is True
    assert catalog_state.session.commits == 0


async def test_archive_restore_and_history_retention(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    notebook = _seed(catalog_state.repository)["notebook"]

    archived = await client.post(f"/products/{notebook.id}/archive", headers=_auth(catalog_key))
    assert archived.status_code == 200
    assert archived.json()["data"]["is_active"] is False
    assert archived.json()["data"]["stock_status"] == "archived"

    again = await client.post(f"/products/{notebook.id}/archive", headers=_auth(catalog_key))
    assert again.status_code == 409
    assert _error(again)["code"] == "PRODUCT_ARCHIVED"

    restored = await client.post(f"/products/{notebook.id}/restore", headers=_auth(catalog_key))
    assert restored.status_code == 200
    assert restored.json()["data"]["is_active"] is True

    # The row and its stock history remain after archive/restore.
    assert notebook.id in catalog_state.repository.products
    assert [entry["action"] for entry in catalog_state.session.activity] == [
        "product.archived",
        "product.restored",
    ]


async def test_restore_active_product_is_idempotent(
    client: AsyncClient,
    catalog_state: CatalogState,
    catalog_key: LocalKey,
) -> None:
    tote = _seed(catalog_state.repository)["tote"]

    response = await client.post(f"/products/{tote.id}/restore", headers=_auth(catalog_key))

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is True
    assert catalog_state.session.activity == []


async def test_sku_suggestion_is_owner_only(
    client: AsyncClient,
    catalog_key: LocalKey,
) -> None:
    owner = await client.get("/products/sku-suggestion", headers=_auth(catalog_key))
    assert owner.status_code == 200
    assert SKU_PATTERN.fullmatch(owner.json()["data"]["sku"])

    staff = await client.get("/products/sku-suggestion", headers=_auth(catalog_key, "staff"))
    assert staff.status_code == 403


async def test_archive_and_restore_missing_product(
    client: AsyncClient,
    catalog_key: LocalKey,
) -> None:
    archive = await client.post(f"/products/{uuid4()}/archive", headers=_auth(catalog_key))
    assert archive.status_code == 404

    restore = await client.post(f"/products/{uuid4()}/restore", headers=_auth(catalog_key))
    assert restore.status_code == 404


async def test_unauthorized_requests_are_rejected(client: AsyncClient) -> None:
    response = await client.get("/products")
    assert response.status_code == 401
    assert _error(response)["code"] == "UNAUTHENTICATED"


def test_product_record_derivations() -> None:
    record = make_product(
        name="Derived",
        sku="SKU-999999",
        purchase_price_paise=100,
        selling_price_paise=400,
        stock_quantity=3,
        low_stock_threshold=3,
    )

    assert record.inventory_value_paise == 300
    assert record.profit_margin_pct == 75.0
    assert record.stock_status == "low"

    zero = make_product(
        name="Zero",
        sku="SKU-999998",
        selling_price_paise=0,
        stock_quantity=0,
    )
    assert zero.profit_margin_pct is None
    assert zero.stock_status == "out"

    archived = make_product(
        name="Gone",
        sku="SKU-999997",
        stock_quantity=0,
        is_active=False,
    )
    assert archived.stock_status == "archived"
