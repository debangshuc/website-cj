from __future__ import annotations

import logging
import uuid
from datetime import datetime

import pytest
from httpx import AsyncClient

from app.core import db


@pytest.fixture
def db_not_touched(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _fail() -> None:
        raise AssertionError("/health must not touch the database")

    monkeypatch.setattr(db, "check_database", _fail)


async def test_liveness_returns_ok_without_database(
    client: AsyncClient,
    db_not_touched: None,
) -> None:
    response = await client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == "0.1.0"
    assert datetime.fromisoformat(body["time"]).tzinfo is not None
    assert response.headers["x-request-id"]
    assert response.headers["cache-control"] == "no-store"


async def test_readiness_returns_ready_when_database_answers(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = 0

    async def _ok() -> None:
        nonlocal calls
        calls += 1

    monkeypatch.setattr(db, "check_database", _ok)

    response = await client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
    assert calls == 1


async def test_readiness_returns_503_envelope_when_database_is_down(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _down() -> None:
        raise RuntimeError("connection refused")

    monkeypatch.setattr(db, "check_database", _down)

    response = await client.get("/health/ready")

    assert response.status_code == 503
    error = response.json()["error"]
    assert error["code"] == "SERVICE_UNAVAILABLE"
    assert error["message"] == "Database is unavailable."
    assert error["request_id"] == response.headers["x-request-id"]
    assert "connection refused" not in response.text


async def test_supplied_request_id_is_echoed(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"X-Request-ID": "support-case-123"})

    assert response.headers["x-request-id"] == "support-case-123"
    assert response.headers["cache-control"] == "no-store"


async def test_invalid_request_id_is_replaced_with_uuid(client: AsyncClient) -> None:
    response = await client.get("/health", headers={"X-Request-ID": "not valid!"})

    generated = response.headers["x-request-id"]
    assert generated != "not valid!"
    assert uuid.UUID(generated)


async def test_health_probes_are_not_info_access_logged(
    client: AsyncClient,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _ok() -> None:
        return None

    monkeypatch.setattr(db, "check_database", _ok)
    caplog.set_level(logging.INFO, logger="app.request")

    await client.get("/health")
    await client.get("/health/ready")

    access_records = [record for record in caplog.records if record.name == "app.request"]
    assert access_records == []

    await client.get("/api/v1/does-not-exist")

    access_records = [record for record in caplog.records if record.name == "app.request"]
    assert len(access_records) == 1
    assert access_records[0].path == "/api/v1/does-not-exist"  # type: ignore[attr-defined]
