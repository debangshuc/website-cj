"""BE-ADM-03 CSV export API tests: headers, filters, streaming format, guards, activity."""

from __future__ import annotations

import csv
import io
import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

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
    APPAREL_ID,
    BASE_TIME,
    FakeProductRepository,
    FakeSession,
    make_product,
)
from tests.inventory_support import FakeInventoryRepository
from tests.sales_support import CASH_ID, UPI_ID, FakeSalesRepository

from app.core.auth import JwksCache
from app.core.config import Settings
from app.core.db import get_session
from app.main import create_app
from app.modules.catalog.dependencies import get_catalog_repository
from app.modules.catalog.models import ProductRecord
from app.modules.exports.csv_format import PRODUCT_HEADERS, SALES_HEADERS
from app.modules.identity.dependencies import get_profile_repository
from app.modules.inventory.dependencies import get_inventory_repository
from app.modules.sales.dependencies import get_sales_repository


@dataclass
class ExportState:
    products: FakeProductRepository
    inventory: FakeInventoryRepository
    sales: FakeSalesRepository
    session: FakeSession
    profiles: FakeProfileRepository


@pytest.fixture(scope="module")
def export_key() -> LocalKey:
    return generate_rsa_key("exports-test-key")


@pytest.fixture
def export_state() -> ExportState:
    products = FakeProductRepository()
    return ExportState(
        products=products,
        inventory=FakeInventoryRepository(products),
        sales=FakeSalesRepository(products),
        session=FakeSession(),
        profiles=FakeProfileRepository(owner_profile(), staff_profile()),
    )


@pytest.fixture
def export_app(export_key: LocalKey, export_state: ExportState) -> FastAPI:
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
        fetcher=FakeJwks(export_key),
        cache_ttl_seconds=300.0,
        min_refresh_interval_seconds=0.0,
    )
    application.dependency_overrides[get_session] = lambda: export_state.session
    application.dependency_overrides[get_catalog_repository] = lambda: export_state.products
    application.dependency_overrides[get_sales_repository] = lambda: export_state.sales
    application.dependency_overrides[get_inventory_repository] = lambda: export_state.inventory
    application.dependency_overrides[get_profile_repository] = lambda: export_state.profiles
    return application


@pytest.fixture
async def client(export_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=export_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


@pytest.fixture(autouse=True)
def _frozen_now(monkeypatch: pytest.MonkeyPatch) -> None:
    fixed = datetime(2026, 12, 11, 12, 0, tzinfo=UTC)
    monkeypatch.setattr("app.modules.sales.service.utcnow", lambda: fixed)
    monkeypatch.setattr("app.modules.exports.service.now", lambda: fixed)


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _rows(response: Any) -> list[list[str]]:
    assert response.content.startswith(b"\xef\xbb\xbf"), "missing UTF-8 BOM"
    body = response.content[3:].decode("utf-8")
    return list(csv.reader(io.StringIO(body, newline="")))


def _assert_crlf(response: Any) -> None:
    content = response.content
    assert b"\r\n" in content
    assert content.count(b"\n") == content.count(b"\r\n"), "found a bare LF line ending"


def _seed_products(state: ExportState) -> dict[str, ProductRecord]:
    pin = make_product(
        name="Chibi Enamel Pin",
        sku="PIN-001",
        stock_quantity=50,
        purchase_price_paise=18_000,
        selling_price_paise=39_900,
    )
    tee = make_product(
        name="Retro Tee",
        sku="TEE-001",
        category_id=APPAREL_ID,
        stock_quantity=2,
        low_stock_threshold=5,
        purchase_price_paise=4_000,
        selling_price_paise=12_900,
    )
    sold_out = make_product(
        name="Sold Out Tote",
        sku="TOTE-001",
        stock_quantity=0,
        purchase_price_paise=10_000,
        selling_price_paise=25_000,
    )
    archived = make_product(
        name="Old Sticker",
        sku="OLD-001",
        is_active=False,
        stock_quantity=0,
    )
    injected = make_product(
        name='=HYPERLINK("http://evil")',
        sku="INJ-001",
        stock_quantity=10,
        purchase_price_paise=1_000,
        selling_price_paise=2_000,
    )
    for product in (pin, tee, sold_out, archived, injected):
        state.products.products[product.id] = product
    return {
        "pin": pin,
        "tee": tee,
        "sold_out": sold_out,
        "archived": archived,
        "injected": injected,
    }


async def _create_sale(
    client: AsyncClient,
    key: LocalKey,
    items: list[dict[str, Any]],
    *,
    sold_at: str,
    payment_method_id: UUID = UPI_ID,
    customer_name: str | None = None,
    customer_phone: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "client_reference": str(uuid4()),
        "payment_method_id": str(payment_method_id),
        "sold_at": sold_at,
        "items": items,
    }
    if customer_name is not None:
        payload["customer_name"] = customer_name
    if customer_phone is not None:
        payload["customer_phone"] = customer_phone
    if note is not None:
        payload["note"] = note
    response = await client.post("/sales", json=payload, headers=_auth(key))
    assert response.status_code == 201, response.text
    return response.json()["data"]


async def test_products_export_headers_bom_crlf_money_and_injection(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    _seed_products(export_state)

    response = await client.get("/exports/products.csv", headers=_auth(export_key))

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert re.fullmatch(
        r'attachment; filename="retro-chibi-products_\d{4}-\d{2}-\d{2}\.csv"',
        response.headers["content-disposition"],
    )
    _assert_crlf(response)
    rows = _rows(response)
    assert rows[0] == list(PRODUCT_HEADERS)
    assert len(rows) == 5  # header + four active products; the archived row is excluded
    by_sku = {row[1]: row for row in rows[1:]}
    assert set(by_sku) == {"PIN-001", "TEE-001", "TOTE-001", "INJ-001"}

    pin = by_sku["PIN-001"]
    assert pin[0] == "Chibi Enamel Pin"
    assert pin[2] == "Accessories"
    assert pin[4] == "180.00"
    assert pin[5] == "399.00"
    assert pin[6] == "50"
    assert pin[8] == "in"
    assert pin[9] == "9000.00"
    assert pin[10] == "true"

    assert by_sku["TEE-001"][8] == "low"
    assert by_sku["TOTE-001"][8] == "out"
    assert by_sku["INJ-001"][0] == '\'=HYPERLINK("http://evil")'


async def test_products_export_reuses_list_filters(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    _seed_products(export_state)
    headers = _auth(export_key)

    async def skus(query: str) -> list[str]:
        response = await client.get(f"/exports/products.csv?{query}", headers=headers)
        assert response.status_code == 200, response.text
        return [row[1] for row in _rows(response)[1:]]

    assert await skus("q=TEE") == ["TEE-001"]
    assert await skus(f"category={APPAREL_ID}") == ["TEE-001"]
    assert await skus("stock=low") == ["TEE-001"]
    assert await skus("stock=out") == ["TOTE-001"]
    assert await skus("stock=archived") == ["OLD-001"]
    assert await skus("include_archived=true") == [
        "INJ-001",
        "PIN-001",
        "OLD-001",
        "TEE-001",
        "TOTE-001",
    ]
    assert set(await skus("sort=price_desc")) == {
        "PIN-001",
        "TEE-001",
        "TOTE-001",
        "INJ-001",
    }


async def test_products_export_ignores_list_pagination(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    for index in range(30):
        product = make_product(
            name=f"Bulk Product {index:02d}",
            sku=f"BULK-{index:03d}",
            stock_quantity=10,
        )
        export_state.products.products[product.id] = product

    response = await client.get(
        "/exports/products.csv?page=1&page_size=10",
        headers=_auth(export_key),
    )

    assert response.status_code == 200, response.text
    assert len(_rows(response)) == 31


async def test_sales_export_is_line_level_with_ist_dates_and_decimals(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    products = _seed_products(export_state)
    pin = products["pin"]
    tee = products["tee"]

    first = await _create_sale(
        client,
        export_key,
        [
            {"product_id": str(pin.id), "quantity": 2},
            {"product_id": str(tee.id), "quantity": 1},
        ],
        sold_at="2026-12-10T10:00:00+05:30",
        customer_name='=HYPERLINK("http://evil")',
        customer_phone="+91 98765 43210",
        note="=1+1",
    )
    second = await _create_sale(
        client,
        export_key,
        [{"product_id": str(pin.id), "quantity": 1}],
        sold_at="2026-12-11T12:00:00+05:30",
        payment_method_id=CASH_ID,
        customer_name="Asha",
    )

    response = await client.get(
        "/exports/sales.csv?from=2026-12-10&to=2026-12-10",
        headers=_auth(export_key),
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="retro-chibi-sales_2026-12-10_2026-12-10.csv"'
    )
    _assert_crlf(response)
    rows = _rows(response)
    assert rows[0] == list(SALES_HEADERS)
    assert len(rows) == 3  # header + two line rows for the first sale
    pin_row, tee_row = rows[1], rows[2]

    assert pin_row[0] == first["sale_code"]
    assert pin_row[1] == "2026-12-10 10:00:00"
    assert pin_row[2] == "completed"
    assert pin_row[3] == "UPI"
    assert pin_row[4] == '\'=HYPERLINK("http://evil")'
    assert pin_row[5] == "'+91 98765 43210"
    assert pin_row[6] == "Chibi Enamel Pin"
    assert pin_row[7] == "PIN-001"
    assert pin_row[8] == "2"
    assert pin_row[9] == "399.00"
    assert pin_row[10] == "798.00"
    assert pin_row[11] == "180.00"
    assert pin_row[12] == "360.00"
    assert pin_row[13] == "438.00"
    assert pin_row[14] == "927.00"
    assert pin_row[15] == "400.00"
    assert pin_row[16] == "527.00"
    assert pin_row[17] == "Retro Chibi Owner"
    assert pin_row[18] == "'=1+1"

    assert tee_row[0] == first["sale_code"]
    assert tee_row[6] == "Retro Tee"
    assert tee_row[8] == "1"
    assert tee_row[10] == "129.00"
    assert tee_row[14] == "927.00"

    assert second["sale_code"] not in {pin_row[0], tee_row[0]}


async def test_sales_export_reuses_list_filters_and_date_range(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    products = _seed_products(export_state)
    pin = products["pin"]
    tee = products["tee"]

    first = await _create_sale(
        client,
        export_key,
        [
            {"product_id": str(pin.id), "quantity": 2},
            {"product_id": str(tee.id), "quantity": 1},
        ],
        sold_at="2026-12-10T10:00:00+05:30",
        customer_name='=HYPERLINK("http://evil")',
        customer_phone="+91 98765 43210",
    )
    second = await _create_sale(
        client,
        export_key,
        [{"product_id": str(pin.id), "quantity": 1}],
        sold_at="2026-12-11T12:00:00+05:30",
        payment_method_id=CASH_ID,
        customer_name="Asha",
    )

    headers = _auth(export_key)

    async def sale_codes(query: str) -> tuple[list[str], str]:
        response = await client.get(f"/exports/sales.csv?{query}", headers=headers)
        assert response.status_code == 200, response.text
        return (
            [row[0] for row in _rows(response)[1:]],
            response.headers["content-disposition"],
        )

    codes, _ = await sale_codes("from=2026-12-10&to=2026-12-11")
    assert codes.count(first["sale_code"]) == 2
    assert codes.count(second["sale_code"]) == 1

    codes, disposition = await sale_codes("")
    assert codes.count(first["sale_code"]) == 2
    assert codes.count(second["sale_code"]) == 1
    assert disposition == 'attachment; filename="retro-chibi-sales_2026-11-12_2026-12-11.csv"'

    codes, _ = await sale_codes(f"payment={CASH_ID}")
    assert codes == [second["sale_code"]]

    codes, _ = await sale_codes(f"product={tee.id}")
    assert codes == [first["sale_code"], first["sale_code"]]

    codes, _ = await sale_codes("q=Asha")
    assert codes == [second["sale_code"]]

    state = export_state.sales.sales[UUID(first["id"])]
    export_state.sales.sales[state.id] = replace(
        state,
        status="void",
        voided_at=BASE_TIME,
        voided_by=OWNER_ID,
        voided_by_name="Retro Chibi Owner",
        void_reason="Wrong entry",
    )
    codes, _ = await sale_codes("from=2026-12-10&to=2026-12-11&status=void")
    assert codes == [first["sale_code"], first["sale_code"]]
    codes, _ = await sale_codes("from=2026-12-10&to=2026-12-11&status=completed")
    assert codes == [second["sale_code"]]


async def test_staff_gets_403_and_writes_no_activity(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    _seed_products(export_state)
    headers = _auth(export_key, role="staff")

    for path in (
        "/exports/products.csv",
        "/exports/sales.csv?from=2026-12-10&to=2026-12-11",
    ):
        response = await client.get(path, headers=headers)
        assert response.status_code == 403
        assert _error(response)["code"] == "FORBIDDEN"

    assert export_state.session.activity == []


async def test_owner_export_writes_activity_without_search_pii(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    products = _seed_products(export_state)
    await _create_sale(
        client,
        export_key,
        [{"product_id": str(products["pin"].id), "quantity": 1}],
        sold_at="2026-12-10T10:00:00+05:30",
        customer_name="Asha",
        customer_phone="+91 98765 43210",
    )
    headers = _auth(export_key)

    response = await client.get(
        "/exports/products.csv?q=PIN",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    exported = [
        entry for entry in export_state.session.activity if entry["action"] == "export.downloaded"
    ]
    assert len(exported) == 1
    assert exported[0]["action"] == "export.downloaded"
    assert exported[0]["entity_type"] == "export"
    assert exported[0]["actor_id"] == OWNER_ID
    assert json.loads(exported[0]["metadata"])["row_count"] == 1
    assert "PIN" not in exported[0]["metadata"]

    response = await client.get(
        "/exports/sales.csv?from=2026-12-10&to=2026-12-10&q=Asha",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    exported = [
        entry for entry in export_state.session.activity if entry["action"] == "export.downloaded"
    ]
    assert len(exported) == 2
    sales_entry = exported[1]
    metadata = json.loads(sales_entry["metadata"])
    assert metadata["row_count"] == 1
    assert metadata["from"] == "2026-12-10"
    assert metadata["to"] == "2026-12-10"
    serialized = json.dumps(metadata)
    assert "98765" not in serialized
    assert "Asha" not in serialized
    assert "q" not in metadata


async def test_empty_export_is_header_only_and_still_logged(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    _seed_products(export_state)

    response = await client.get(
        "/exports/products.csv?q=does-not-exist",
        headers=_auth(export_key),
    )

    assert response.status_code == 200
    rows = _rows(response)
    assert rows == [list(PRODUCT_HEADERS)]
    assert json.loads(export_state.session.activity[0]["metadata"])["row_count"] == 0


async def test_invalid_filters_match_list_validation(
    client: AsyncClient,
    export_key: LocalKey,
    export_state: ExportState,
) -> None:
    headers = _auth(export_key)

    product_response = await client.get(
        "/exports/products.csv?stock=bogus",
        headers=headers,
    )
    assert product_response.status_code == 422
    assert _error(product_response)["code"] == "INVALID_FILTER"

    sort_response = await client.get(
        "/exports/products.csv?sort=bogus",
        headers=headers,
    )
    assert sort_response.status_code == 422
    assert _error(sort_response)["code"] == "INVALID_SORT"

    date_response = await client.get(
        "/exports/sales.csv?from=2026-12-11&to=2026-12-10",
        headers=headers,
    )
    assert date_response.status_code == 422
    assert _error(date_response)["code"] == "INVALID_FILTER"

    status_response = await client.get(
        "/exports/sales.csv?status=bogus",
        headers=headers,
    )
    assert status_response.status_code == 422
    assert _error(status_response)["code"] == "INVALID_FILTER"

    range_response = await client.get(
        "/exports/sales.csv?from=2020-01-01&to=2026-12-11",
        headers=headers,
    )
    assert range_response.status_code == 422
    assert _error(range_response)["code"] == "RANGE_TOO_LARGE"
