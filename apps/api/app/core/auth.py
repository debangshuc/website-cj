"""Supabase JWT verification, JWKS cache and the `CurrentUser` identity object.

Verification follows 06-api-contract.md §2 and 03-personas-and-permissions.md §5:

1. read the bearer token;
2. allowlist the algorithm (`RS256`, `ES256`);
3. resolve the signing key from a cached JWKS document, refreshing on an unknown
   `kid` (rate-limited to avoid an attacker forcing a fetch per request);
4. verify signature, issuer, audience, `exp`, `nbf` and `iat` with ≤ 60 s skew;
5. resolve the profile in the identity module.

Roles are never read from token claims.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any, cast
from uuid import UUID

import httpx
import jwt
from jwt import PyJWK, PyJWKSet
from jwt.exceptions import ExpiredSignatureError, InvalidTokenError, PyJWKSetError
from starlette.requests import Request

from app.core.errors import ApiError
from app.core.permissions import Role, permissions_for

ALLOWED_ALGORITHMS: frozenset[str] = frozenset({"RS256", "ES256"})
JWKS_HTTP_TIMEOUT_SECONDS = 5.0
JWKS_MIN_REFRESH_SECONDS = 5.0

JwksFetcher = Callable[[str], Awaitable[Mapping[str, Any]]]


class JwksUnavailableError(Exception):
    """The JWKS document could not be fetched or parsed."""


class UnknownSigningKeyError(JwksUnavailableError):
    """The token's `kid` is absent from a freshly fetched JWKS document."""


async def _fetch_jwks(url: str) -> Mapping[str, Any]:
    async with httpx.AsyncClient(timeout=JWKS_HTTP_TIMEOUT_SECONDS) as client:
        response = await client.get(url)
        response.raise_for_status()
        payload: Any = response.json()
    if not isinstance(payload, dict):
        raise JwksUnavailableError("JWKS payload is not a JSON object")
    return cast(Mapping[str, Any], payload)


class JwksCache:
    """Kid-indexed JWKS cache with TTL and refresh-on-unknown-kid."""

    def __init__(
        self,
        jwks_url: str | None,
        *,
        fetcher: JwksFetcher | None = None,
        cache_ttl_seconds: float = 300.0,
        min_refresh_interval_seconds: float = JWKS_MIN_REFRESH_SECONDS,
    ) -> None:
        self._jwks_url = jwks_url
        self._fetch = fetcher or _fetch_jwks
        self._cache_ttl_seconds = cache_ttl_seconds
        self._min_refresh_interval_seconds = min_refresh_interval_seconds
        self._keys: dict[str, PyJWK] = {}
        self._fetched_at: float | None = None
        self._last_attempt_at: float | None = None
        self._lock = asyncio.Lock()

    @property
    def cache_age_seconds(self) -> float | None:
        """Seconds since the last successful fetch, for diagnostics and tests."""
        if self._fetched_at is None:
            return None
        return time.monotonic() - self._fetched_at

    def _is_stale(self, now: float) -> bool:
        return self._fetched_at is None or now - self._fetched_at >= self._cache_ttl_seconds

    def _refresh_is_throttled(self, now: float) -> bool:
        return (
            self._last_attempt_at is not None
            and now - self._last_attempt_at < self._min_refresh_interval_seconds
        )

    async def get_signing_key(self, kid: str) -> PyJWK:
        """Return the key for `kid`, refreshing once when it is unknown or stale."""
        now = time.monotonic()
        cached = self._keys.get(kid)
        if cached is not None and not self._is_stale(now):
            return cached

        async with self._lock:
            now = time.monotonic()
            cached = self._keys.get(kid)
            if cached is not None and not self._is_stale(now):
                return cached

            if self._refresh_is_throttled(now):
                if cached is not None:
                    return cached
                raise UnknownSigningKeyError("Signing key is not present in the JWKS cache")

            self._last_attempt_at = now
            try:
                await self._refresh(now)
            except JwksUnavailableError:
                # Do not cache a failed fetch: the next request should retry instead
                # of treating a valid token as permanently invalid.
                self._last_attempt_at = None
                # Prefer a stale-but-valid key over failing every request during a
                # transient JWKS outage. Only keys already trusted are used.
                if cached is not None:
                    return cached
                raise

            refreshed = self._keys.get(kid)
            if refreshed is None:
                raise UnknownSigningKeyError("Signing key is not present in the JWKS document")
            return refreshed

    async def _refresh(self, now: float) -> None:
        if not self._jwks_url:
            raise JwksUnavailableError("SUPABASE_JWKS_URL is not configured")
        try:
            document = await self._fetch(self._jwks_url)
            key_set = PyJWKSet.from_dict(dict(document))
        except (InvalidTokenError, PyJWKSetError, ValueError, httpx.HTTPError) as exc:
            raise JwksUnavailableError("JWKS document could not be loaded") from exc
        except Exception as exc:  # pragma: no cover - unexpected fetcher failures
            raise JwksUnavailableError("JWKS document could not be loaded") from exc

        self._keys = {key.key_id: key for key in key_set.keys if key.key_id}
        self._fetched_at = now


@dataclass(frozen=True, slots=True)
class TokenClaims:
    """Verified claims that matter to the API. Role claims are deliberately absent."""

    subject: str
    issuer: str
    audience: tuple[str, ...]
    expires_at: int
    issued_at: int | None
    not_before: int | None


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """Authenticated, active profile attached to the request."""

    id: UUID
    email: str
    full_name: str
    role: Role
    is_active: bool

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"

    @property
    def permissions(self) -> list[str]:
        return permissions_for(self.role)


def _token_invalid() -> ApiError:
    return ApiError("TOKEN_INVALID", "The access token is invalid.")


def _token_expired() -> ApiError:
    return ApiError("TOKEN_EXPIRED", "The access token has expired.")


def _audience_claim(value: object) -> tuple[str, ...]:
    if isinstance(value, str):
        return (value,)
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return tuple(value)
    return ()


async def verify_access_token(
    token: str,
    *,
    cache: JwksCache,
    issuer: str,
    audience: str,
    leeway_seconds: int,
) -> TokenClaims:
    """Verify a Supabase access token and return its trusted claims."""
    if not issuer or not audience:
        raise ApiError("SERVICE_UNAVAILABLE", "Authentication is not configured.")

    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError as exc:
        raise _token_invalid() from exc

    algorithm = header.get("alg")
    if not isinstance(algorithm, str) or algorithm not in ALLOWED_ALGORITHMS:
        raise _token_invalid()

    kid = header.get("kid")
    if not isinstance(kid, str) or not kid:
        raise _token_invalid()

    try:
        signing_key = await cache.get_signing_key(kid)
    except UnknownSigningKeyError as exc:
        raise _token_invalid() from exc
    except JwksUnavailableError as exc:
        raise ApiError("SERVICE_UNAVAILABLE", "Authentication is unavailable.") from exc

    # A token may claim a `kid` whose key is a different type/algorithm than the
    # header `alg` (for example an RSA key with `ES256`). Reject before PyJWT tries
    # to prepare an incompatible key and raises an uncaught TypeError (500).
    if signing_key.algorithm_name != algorithm:
        raise _token_invalid()

    try:
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=sorted(ALLOWED_ALGORITHMS),
            audience=audience,
            issuer=issuer,
            leeway=leeway_seconds,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except ExpiredSignatureError as exc:
        raise _token_expired() from exc
    except (InvalidTokenError, TypeError) as exc:
        # TypeError is a PyJWT key-preparation failure for a mismatched key type;
        # treat it as a bad token rather than an internal error.
        raise _token_invalid() from exc

    subject = payload.get("sub")
    if not isinstance(subject, str) or not subject:
        raise _token_invalid()

    return TokenClaims(
        subject=subject,
        issuer=str(payload["iss"]),
        audience=_audience_claim(payload.get("aud")),
        expires_at=int(payload["exp"]),
        issued_at=int(payload["iat"]),
        not_before=int(payload["nbf"]) if "nbf" in payload else None,
    )


def get_jwks_cache(request: Request) -> JwksCache:
    """Return the process-wide cache created by the application factory."""
    cache = getattr(request.app.state, "jwks_cache", None)
    if not isinstance(cache, JwksCache):  # pragma: no cover - wiring guard
        raise RuntimeError("JWKS cache is not configured")
    return cache
