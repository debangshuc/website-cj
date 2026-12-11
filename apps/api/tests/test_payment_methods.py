"""BE-ADM-01 payment method tests: CRUD, unique names, order and last-active guard."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from tests.auth_support import (
    OWNER_ID,
    STAFF_ID,
    LocalKey,
    generate_rsa_key,
    make_token,
)
from tests.settings_support import (
    CARD_ID,
    CASH_ID,
    INACTIVE_ID,
    UPI_ID,
    SettingsState,
    default_payment_methods,
    make_app,
    make_state,
)

from app.modules.admin.settings_models import PaymentMethodRecord


@pytest.fixture(scope="module")
def payments_key() -> LocalKey:
    return generate_rsa_key("payments-test-key")


@pytest.fixture
def payments_state() -> SettingsState:
    return make_state()


@pytest.fixture
def payments_app(payments_key: LocalKey, payments_state: SettingsState) -> FastAPI:
    return make_app(payments_state, key=payments_key)


@pytest.fixture
async def client(payments_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=payments_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as http_client:
        yield http_client


def _auth(key: LocalKey, role: str = "owner") -> dict[str, str]:
    subject = OWNER_ID if role == "owner" else STAFF_ID
    return {"Authorization": f"Bearer {make_token(key, sub=subject, role=role)}"}


def _error(response: Any) -> dict[str, Any]:
    return response.json()["error"]


def _only_active(state: SettingsState, name: str = "Cash") -> PaymentMethodRecord:
    method = default_payment_methods()[0]
    assert method.name == name
    record = PaymentMethodRecord(
        id=method.id,
        name=method.name,
        is_active=True,
        sort_order=method.sort_order,
        created_at=method.created_at,
        updated_at=method.updated_at,
    )
    state.repository.payment_methods = {record.id: record}
    return record


async def test_list_returns_active_and_inactive_in_sort_order(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.get("/payment-methods", headers=_auth(payments_key))

    assert response.status_code == 200
    methods = response.json()["data"]
    assert [method["name"] for method in methods] == ["Cash", "UPI", "Card", "Cheque"]
    assert methods[-1]["is_active"] is False
    assert all(set(method) == {"id", "name", "is_active", "sort_order"} for method in methods)


async def test_create_appends_sort_order_and_updates_meta(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.post(
        "/payment-methods",
        headers=_auth(payments_key),
        json={"name": "  Wallet  "},
    )

    assert response.status_code == 201
    created = response.json()["data"]
    assert created["name"] == "Wallet"
    assert created["sort_order"] == 50
    assert created["is_active"] is True

    meta = (await client.get("/meta", headers=_auth(payments_key))).json()["data"]
    assert [method["name"] for method in meta["payment_methods"]] == [
        "Cash",
        "UPI",
        "Card",
        "Wallet",
    ]

    activity = payments_state.session.activity[-1]
    assert activity["action"] == "payment_method.created"
    assert activity["entity_id"] == UUID(created["id"])


async def test_create_honours_explicit_sort_order(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.post(
        "/payment-methods",
        headers=_auth(payments_key),
        json={"name": "Wallet", "sort_order": 5},
    )

    assert response.status_code == 201
    assert response.json()["data"]["sort_order"] == 5
    meta = (await client.get("/meta", headers=_auth(payments_key))).json()["data"]
    assert meta["payment_methods"][0]["name"] == "Wallet"


@pytest.mark.parametrize("name", ["upi", "CASH", "  Card  "])
async def test_duplicate_names_are_rejected_case_insensitively(
    client: AsyncClient,
    payments_key: LocalKey,
    name: str,
) -> None:
    response = await client.post(
        "/payment-methods",
        headers=_auth(payments_key),
        json={"name": name},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "DUPLICATE_PAYMENT_METHOD"


@pytest.mark.parametrize(
    "payload",
    [
        {"name": ""},
        {"name": "x" * 41},
        {"name": "Wallet", "unknown": 1},
    ],
)
async def test_create_validation(
    client: AsyncClient,
    payments_key: LocalKey,
    payload: dict[str, Any],
) -> None:
    response = await client.post(
        "/payment-methods",
        headers=_auth(payments_key),
        json=payload,
    )

    assert response.status_code == 422
    assert _error(response)["code"] == "VALIDATION_ERROR"


async def test_rename_persists_and_keeps_identity(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.patch(
        f"/payment-methods/{UPI_ID}",
        headers=_auth(payments_key),
        json={"name": "UPI / QR"},
    )

    assert response.status_code == 200
    assert response.json()["data"]["id"] == str(UPI_ID)
    assert response.json()["data"]["name"] == "UPI / QR"
    assert payments_state.repository.payment_methods[UPI_ID].name == "UPI / QR"

    activity = payments_state.session.activity[-1]
    assert activity["action"] == "payment_method.updated"
    assert json.loads(activity["metadata"])["changed_fields"] == ["name"]


async def test_rename_collision_is_rejected(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.patch(
        f"/payment-methods/{UPI_ID}",
        headers=_auth(payments_key),
        json={"name": "cash"},
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "DUPLICATE_PAYMENT_METHOD"


async def test_rename_can_fix_casing_of_the_same_name(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.patch(
        f"/payment-methods/{CASH_ID}",
        headers=_auth(payments_key),
        json={"name": "CASH"},
    )

    assert response.status_code == 200
    assert response.json()["data"]["name"] == "CASH"


async def test_reorder_changes_meta_order(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.patch(
        f"/payment-methods/{CARD_ID}",
        headers=_auth(payments_key),
        json={"sort_order": 1},
    )

    assert response.status_code == 200
    meta = (await client.get("/meta", headers=_auth(payments_key))).json()["data"]
    assert [method["name"] for method in meta["payment_methods"]] == [
        "Card",
        "Cash",
        "UPI",
    ]


async def test_update_requires_a_change(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    response = await client.patch(
        f"/payment-methods/{UPI_ID}",
        headers=_auth(payments_key),
        json={},
    )

    assert response.status_code == 422


async def test_deactivate_non_last_method(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.post(
        f"/payment-methods/{UPI_ID}/deactivate",
        headers=_auth(payments_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is False
    meta = (await client.get("/meta", headers=_auth(payments_key))).json()["data"]
    assert "UPI" not in [method["name"] for method in meta["payment_methods"]]
    settings = (await client.get("/settings", headers=_auth(payments_key))).json()["data"]
    assert "UPI" in [method["name"] for method in settings["payment_methods"]]
    assert payments_state.session.activity[-1]["action"] == "payment_method.deactivated"


async def test_last_active_method_cannot_be_deactivated(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    _only_active(payments_state)

    response = await client.post(
        f"/payment-methods/{CASH_ID}/deactivate",
        headers=_auth(payments_key),
    )

    assert response.status_code == 409
    assert _error(response)["code"] == "LAST_ACTIVE_PAYMENT_METHOD"
    assert payments_state.repository.payment_methods[CASH_ID].is_active is True
    assert payments_state.session.activity == []


async def test_deactivate_is_idempotent(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.post(
        f"/payment-methods/{INACTIVE_ID}/deactivate",
        headers=_auth(payments_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is False
    assert payments_state.session.activity == []


async def test_reactivate_method(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.post(
        f"/payment-methods/{INACTIVE_ID}/reactivate",
        headers=_auth(payments_key),
    )

    assert response.status_code == 200
    assert response.json()["data"]["is_active"] is True
    meta = (await client.get("/meta", headers=_auth(payments_key))).json()["data"]
    assert "Cheque" in [method["name"] for method in meta["payment_methods"]]
    assert payments_state.session.activity[-1]["action"] == "payment_method.reactivated"


async def test_reactivate_is_idempotent(
    client: AsyncClient,
    payments_key: LocalKey,
    payments_state: SettingsState,
) -> None:
    response = await client.post(
        f"/payment-methods/{UPI_ID}/reactivate",
        headers=_auth(payments_key),
    )

    assert response.status_code == 200
    assert payments_state.session.activity == []


async def test_unknown_method_is_not_found(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    missing = uuid4()
    for method, path, payload in [
        ("PATCH", f"/payment-methods/{missing}", {"name": "Wallet"}),
        ("POST", f"/payment-methods/{missing}/deactivate", None),
        ("POST", f"/payment-methods/{missing}/reactivate", None),
    ]:
        response = await client.request(
            method,
            path,
            headers=_auth(payments_key),
            json=payload,
        )
        assert response.status_code == 404, path
        assert _error(response)["code"] == "NOT_FOUND"


async def test_staff_cannot_manage_payment_methods(
    client: AsyncClient,
    payments_key: LocalKey,
) -> None:
    requests = [
        ("POST", "/payment-methods", {"name": "Wallet"}),
        ("PATCH", f"/payment-methods/{UPI_ID}", {"name": "UPI / QR"}),
        ("POST", f"/payment-methods/{UPI_ID}/deactivate", None),
        ("POST", f"/payment-methods/{INACTIVE_ID}/reactivate", None),
    ]
    for method, path, payload in requests:
        response = await client.request(
            method,
            path,
            headers=_auth(payments_key, "staff"),
            json=payload,
        )
        assert response.status_code == 403, path
