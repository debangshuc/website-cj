"""Supabase Auth admin adapter for invites, resends and bans.

The adapter is intentionally small so tests can replace it with an in-memory fake.
The service-role key is read from settings and never returned, logged or placed in
an error message. No call is made when the adapter is not configured.
"""

from __future__ import annotations

from typing import Any, Protocol, cast
from uuid import UUID

import httpx

INVITE_PATH = "/auth/v1/invite"
BAN_DURATION = "876000h"  # ~100 years; Supabase accepts a Go duration string.
UNBAN_DURATION = "none"
ERROR_MESSAGE_LIMIT = 200


class SupabaseAdminError(Exception):
    """Supabase Auth rejected the admin call or could not be reached."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class SupabaseAdminNotConfiguredError(SupabaseAdminError):
    """The service-role key or project URL is missing."""

    def __init__(self) -> None:
        super().__init__(503, "Supabase Auth admin is not configured.")


class SupabaseAdmin(Protocol):
    """Admin operations the users service depends on."""

    async def invite_user(self, *, email: str, full_name: str, role: str) -> UUID: ...

    async def resend_invite(self, *, email: str) -> None: ...

    async def set_banned(self, *, user_id: UUID, banned: bool) -> None: ...


def _error_message(response: httpx.Response) -> str:
    """A short, safe diagnostics message; never echoes credentials."""
    try:
        payload: Any = response.json()
    except ValueError:
        return "Supabase Auth rejected the request."
    if isinstance(payload, dict):
        mapping = cast(dict[str, Any], payload)
        for key in ("msg", "message", "error_description", "error"):
            value = mapping.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:ERROR_MESSAGE_LIMIT]
    return "Supabase Auth rejected the request."


class HttpSupabaseAdmin:
    """HTTP adapter over the GoTrue admin API.

    `transport` exists so tests can use `httpx.MockTransport`; production leaves it
    as `None` and uses the default network transport.
    """

    def __init__(
        self,
        *,
        supabase_url: str,
        service_role_key: str,
        invite_redirect_url: str,
        timeout_seconds: float = 10.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base_url = supabase_url.strip().rstrip("/")
        self._service_role_key = service_role_key.strip()
        self._invite_redirect_url = invite_redirect_url
        self._timeout_seconds = timeout_seconds
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._base_url and self._service_role_key)

    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._service_role_key,
            "Authorization": f"Bearer {self._service_role_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json: dict[str, Any] | None = None,
        params: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        if not self.configured:
            raise SupabaseAdminNotConfiguredError()

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout_seconds,
                transport=self._transport,
            ) as client:
                response = await client.request(
                    method,
                    f"{self._base_url}{path}",
                    headers=self._headers(),
                    json=json,
                    params=params,
                )
        except httpx.HTTPError as exc:
            raise SupabaseAdminError(503, "Supabase Auth is unavailable.") from exc

        if response.status_code >= 400:
            raise SupabaseAdminError(response.status_code, _error_message(response))

        try:
            payload: Any = response.json()
        except ValueError as exc:
            raise SupabaseAdminError(502, "Supabase Auth returned an invalid response.") from exc
        if not isinstance(payload, dict):
            raise SupabaseAdminError(502, "Supabase Auth returned an invalid response.")
        return cast(dict[str, Any], payload)

    async def invite_user(self, *, email: str, full_name: str, role: str) -> UUID:
        payload = await self._request(
            "POST",
            INVITE_PATH,
            json={
                "email": email,
                "data": {"full_name": full_name, "role": role},
            },
            params={"redirect_to": self._invite_redirect_url},
        )
        raw_id = payload.get("id")
        try:
            return UUID(str(raw_id))
        except (TypeError, ValueError) as exc:
            raise SupabaseAdminError(
                502, "Supabase Auth returned an invalid invite response."
            ) from exc

    async def resend_invite(self, *, email: str) -> None:
        # GoTrue's /invite resends when the user exists but is not confirmed; it
        # returns 422 for a confirmed account (mapped to INVITE_NOT_PENDING).
        await self._request(
            "POST",
            INVITE_PATH,
            json={"email": email},
            params={"redirect_to": self._invite_redirect_url},
        )

    async def set_banned(self, *, user_id: UUID, banned: bool) -> None:
        await self._request(
            "PUT",
            f"/auth/v1/admin/users/{user_id}",
            json={"ban_duration": BAN_DURATION if banned else UNBAN_DURATION},
        )
