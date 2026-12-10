from __future__ import annotations

from httpx import AsyncClient


async def test_unknown_route_uses_error_envelope(client: AsyncClient) -> None:
    response = await client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"
    error = response.json()["error"]
    assert error["code"] == "NOT_FOUND"
    assert isinstance(error["message"], str) and error["message"]
    assert error["request_id"] == response.headers["x-request-id"]


async def test_validation_error_uses_error_envelope(client: AsyncClient) -> None:
    response = await client.get("/__test__/validation", params={"q": "not-an-int"})

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["request_id"] == response.headers["x-request-id"]
    fields = error["details"]["fields"]
    assert fields
    assert fields[0]["field"] == "query.q"
    assert "int" in fields[0]["message"].lower() or "integer" in fields[0]["type"].lower()


async def test_raised_api_error_uses_error_envelope(client: AsyncClient) -> None:
    response = await client.get("/__test__/api-error")

    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "INSUFFICIENT_STOCK"
    assert error["message"] == "Not enough stock for 2 item(s)."
    assert error["details"]["items"][0]["available"] == 3
    assert error["request_id"] == response.headers["x-request-id"]


async def test_unhandled_error_returns_safe_500(client: AsyncClient) -> None:
    response = await client.get("/__test__/boom")

    assert response.status_code == 500
    error = response.json()["error"]
    assert error["code"] == "INTERNAL_ERROR"
    assert error["message"] == "An unexpected error occurred."
    assert "secret detail" not in response.text
    assert "Traceback" not in response.text
    assert error["request_id"] == response.headers["x-request-id"]


async def test_method_not_allowed_uses_error_envelope(client: AsyncClient) -> None:
    response = await client.post("/health")

    assert response.status_code == 405
    error = response.json()["error"]
    assert error["code"] == "METHOD_NOT_ALLOWED"
    assert error["request_id"] == response.headers["x-request-id"]
