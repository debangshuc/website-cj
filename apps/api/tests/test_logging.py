from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime

from app.core.config import Settings
from app.core.logging import JsonFormatter, configure_logging, request_id_var


def _make_record(message: str, **fields: object) -> logging.LogRecord:
    record = logging.LogRecord(
        name="app.request",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg=message,
        args=(),
        exc_info=None,
    )
    for key, value in fields.items():
        setattr(record, key, value)
    return record


def test_json_formatter_emits_structured_request_fields() -> None:
    token = request_id_var.set("req-123")
    try:
        record = _make_record(
            "request_completed",
            method="GET",
            path="/health",
            status=200,
            duration_ms=1.5,
            user_id="user-123",
            error_code=None,
        )
        payload = json.loads(JsonFormatter().format(record))
    finally:
        request_id_var.reset(token)

    assert payload["level"] == "info"
    assert payload["message"] == "request_completed"
    assert payload["request_id"] == "req-123"
    assert payload["method"] == "GET"
    assert payload["path"] == "/health"
    assert payload["status"] == 200
    assert payload["duration_ms"] == 1.5
    assert payload["user_id"] == "user-123"
    assert "error_code" not in payload
    timestamp = datetime.fromisoformat(payload["timestamp"])
    assert timestamp.tzinfo == UTC


def test_json_formatter_includes_exception_only_when_present() -> None:
    try:
        raise RuntimeError("boom")
    except RuntimeError:
        record = logging.LogRecord(
            name="app.errors",
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg="unhandled_exception",
            args=(),
            exc_info=sys.exc_info(),
        )

    payload = json.loads(JsonFormatter().format(record))

    assert "Traceback" in payload["exception"]
    assert "RuntimeError: boom" in payload["exception"]


def test_configure_logging_installs_a_single_json_handler() -> None:
    settings = Settings(_env_file=None, app_env="test", log_level="warning")

    configure_logging(settings)
    configure_logging(settings)

    handler_name = "_retro_chibi_json_handler"
    json_handlers = [
        handler for handler in logging.getLogger().handlers if getattr(handler, handler_name, False)
    ]
    assert len(json_handlers) == 1
    assert isinstance(json_handlers[0].formatter, JsonFormatter)


def test_configure_logging_routes_uvicorn_logs_through_json() -> None:
    configure_logging(Settings(_env_file=None, app_env="test", log_level="warning"))

    for name in ("uvicorn", "uvicorn.error"):
        uvicorn_logger = logging.getLogger(name)
        assert uvicorn_logger.handlers == []
        assert uvicorn_logger.propagate is True
    assert logging.getLogger("uvicorn.access").propagate is False
