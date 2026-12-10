"""Standard error envelope and exception handlers (06-api-contract.md sections 3-4).

Every error response has the shape:

    {"error": {"code": "...", "message": "...", "details": {...}, "request_id": "..."}}

`message` is safe to show to a user; stack traces never leave the server.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import get_logger, get_request_id

logger = get_logger("app.errors")

ERROR_STATUS_BY_CODE: dict[str, int] = {
    "UNAUTHENTICATED": 401,
    "TOKEN_INVALID": 401,
    "TOKEN_EXPIRED": 401,
    "ACCOUNT_INACTIVE": 403,
    "PROFILE_MISSING": 403,
    "FORBIDDEN": 403,
    "NOT_FOUND": 404,
    "VALIDATION_ERROR": 422,
    "INVALID_SORT": 422,
    "INVALID_FILTER": 422,
    "RANGE_TOO_LARGE": 422,
    "FUTURE_SALE_DATE": 422,
    "DUPLICATE_PRODUCT_LINE": 422,
    "DUPLICATE_SKU": 409,
    "DUPLICATE_CATEGORY": 409,
    "DUPLICATE_PAYMENT_METHOD": 409,
    "PRODUCT_ARCHIVED": 409,
    "PRODUCT_HAS_STOCK": 409,
    "PRODUCT_MODIFIED": 409,
    "CATEGORY_IN_USE": 409,
    "LAST_ACTIVE_PAYMENT_METHOD": 409,
    "INSUFFICIENT_STOCK": 409,
    "SALE_ALREADY_VOID": 409,
    "IDEMPOTENCY_CONFLICT": 409,
    "LAST_OWNER": 409,
    "CANNOT_CHANGE_OWN_ROLE": 409,
    "USER_EXISTS": 409,
    "INVITE_NOT_PENDING": 409,
    "INVALID_IMAGE_TYPE": 415,
    "IMAGE_TOO_LARGE": 413,
    "STORAGE_LIMIT_REACHED": 507,
    "RATE_LIMITED": 429,
    "INTERNAL_ERROR": 500,
    "SERVICE_UNAVAILABLE": 503,
}

DEFAULT_CODE_BY_STATUS: dict[int, str] = {
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    413: "IMAGE_TOO_LARGE",
    415: "INVALID_IMAGE_TYPE",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    503: "SERVICE_UNAVAILABLE",
    507: "STORAGE_LIMIT_REACHED",
}

DEFAULT_MESSAGE_BY_CODE: dict[str, str] = {
    "UNAUTHENTICATED": "Authentication is required.",
    "TOKEN_INVALID": "The access token is invalid.",
    "TOKEN_EXPIRED": "The access token has expired.",
    "ACCOUNT_INACTIVE": "This account is inactive.",
    "PROFILE_MISSING": "No profile exists for this account.",
    "FORBIDDEN": "You do not have permission to perform this action.",
    "NOT_FOUND": "Resource not found.",
    "METHOD_NOT_ALLOWED": "Method not allowed.",
    "VALIDATION_ERROR": "The request contains invalid fields.",
    "INVITE_NOT_PENDING": "Only a pending invitation can be resent.",
    "INTERNAL_ERROR": "An unexpected error occurred.",
    "SERVICE_UNAVAILABLE": "A required dependency is unavailable.",
}


class ApiError(Exception):
    """Raise to return a contract-shaped error response."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int | None = None,
        details: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        resolved_status = status_code if status_code is not None else ERROR_STATUS_BY_CODE.get(code)
        if resolved_status is None:
            raise ValueError(f"Unknown error code: {code}")
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = resolved_status
        self.details: dict[str, Any] | None = dict(details) if details is not None else None
        self.headers: dict[str, str] | None = dict(headers) if headers is not None else None


def _request_id(request: Request) -> str:
    """Request ID from the request scope; survives middleware unwinding on 500s."""
    scoped = getattr(request.state, "request_id", None)
    return str(scoped) if scoped else get_request_id()


def error_response(
    request: Request,
    *,
    status_code: int,
    code: str,
    message: str,
    details: Mapping[str, Any] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    """Build the standard error envelope and remember the code for the request log."""
    request.state.error_code = code
    body: dict[str, Any] = {
        "code": code,
        "message": message,
        "request_id": _request_id(request),
    }
    if details is not None:
        body["details"] = dict(details)
    response_headers = {
        "Cache-Control": "no-store",
        "X-Request-ID": _request_id(request),
    }
    if headers is not None:
        response_headers.update(headers)
    return JSONResponse(
        status_code=status_code,
        content={"error": body},
        headers=response_headers,
    )


def _validation_details(exc: RequestValidationError) -> dict[str, Any]:
    fields: list[dict[str, str]] = []
    for error in exc.errors():
        location = ".".join(str(part) for part in error.get("loc", ()))
        fields.append(
            {
                "field": location,
                "message": str(error.get("msg", "Invalid value.")),
                "type": str(error.get("type", "value_error")),
            }
        )
    return {"fields": fields}


async def handle_api_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return error_response(
        request,
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        details=exc.details,
        headers=exc.headers,
    )


async def handle_http_exception(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    fallback_code = DEFAULT_CODE_BY_STATUS.get(exc.status_code, "INTERNAL_ERROR")
    fallback_message = DEFAULT_MESSAGE_BY_CODE.get(fallback_code, "Request failed.")

    code = fallback_code
    message = fallback_message
    details: Mapping[str, Any] | None = None

    if isinstance(exc.detail, Mapping):
        code = str(exc.detail.get("code", fallback_code))
        message = str(exc.detail.get("message", fallback_message))
        raw_details = exc.detail.get("details")
        details = raw_details if isinstance(raw_details, Mapping) else None
    elif isinstance(exc.detail, str) and exc.detail:
        message = exc.detail

    return error_response(
        request,
        status_code=exc.status_code,
        code=code,
        message=message,
        details=details,
        headers=exc.headers,
    )


async def handle_validation_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    return error_response(
        request,
        status_code=422,
        code="VALIDATION_ERROR",
        message=DEFAULT_MESSAGE_BY_CODE["VALIDATION_ERROR"],
        details=_validation_details(exc),
    )


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.exception(
        "unhandled_exception",
        extra={
            "request_id": _request_id(request),
            "method": request.method,
            "path": request.url.path,
            "error_code": "INTERNAL_ERROR",
        },
    )
    return error_response(
        request,
        status_code=500,
        code="INTERNAL_ERROR",
        message=DEFAULT_MESSAGE_BY_CODE["INTERNAL_ERROR"],
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, handle_api_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(Exception, handle_unexpected_error)
