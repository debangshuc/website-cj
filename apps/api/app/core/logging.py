"""Structured JSON logging.

Every log entry is a single JSON object. Request-scoped fields (request ID, method,
path, status, duration, user ID, error code) are attached by the request middleware.
Secrets and request bodies are never logged.
"""

from __future__ import annotations

import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

from app.core.config import Settings

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)

REQUEST_LOG_FIELDS = (
    "method",
    "path",
    "status",
    "duration_ms",
    "user_id",
    "error_code",
)

_HANDLER_MARKER = "_retro_chibi_json_handler"


def get_request_id() -> str:
    """Current request ID, or a placeholder outside a request context."""
    return request_id_var.get() or "unknown"


class JsonFormatter(logging.Formatter):
    """Render log records as one-line JSON objects."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "level": record.levelname.lower(),
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": getattr(record, "request_id", None) or request_id_var.get(),
        }
        for field in REQUEST_LOG_FIELDS:
            value = getattr(record, field, None)
            if value is not None:
                payload[field] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str, ensure_ascii=False)


def configure_logging(settings: Settings) -> None:
    """Install the JSON handler once and set the configured log level."""
    root = logging.getLogger()
    handler = next(
        (h for h in root.handlers if getattr(h, _HANDLER_MARKER, False)),
        None,
    )
    if handler is None:
        handler = logging.StreamHandler(sys.stdout)
        setattr(handler, _HANDLER_MARKER, True)
        handler.setFormatter(JsonFormatter())
        root.addHandler(handler)

    root.setLevel(settings.log_level.upper())

    # Uvicorn's startup/error logs use their own plain-text handlers. Route them
    # through the JSON handler so the log stream stays structured.
    for name in ("uvicorn", "uvicorn.error"):
        uvicorn_logger = logging.getLogger(name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True

    # Uvicorn's default access log is plain text and duplicates the request log.
    access_logger = logging.getLogger("uvicorn.access")
    access_logger.handlers.clear()
    access_logger.propagate = False


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)
