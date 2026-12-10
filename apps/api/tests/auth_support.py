"""Deterministic auth test helpers: local RSA keys, JWKS fixture and fake profiles.

No real Supabase project, network call or committed private key is used. Each test
session generates its own key pairs in memory (13-testing-strategy.md §3.3).
"""

from __future__ import annotations

import json
import time
from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Any
from uuid import UUID

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from jwt.algorithms import ECAlgorithm, RSAAlgorithm

from app.modules.identity.models import ProfileRecord

ISSUER = "https://test-project.supabase.co/auth/v1"
AUDIENCE = "authenticated"
JWKS_URL = "https://test-project.supabase.co/auth/v1/.well-known/jwks.json"

OWNER_ID = UUID("11111111-1111-4111-8111-111111111111")
STAFF_ID = UUID("22222222-2222-4222-8222-222222222222")
MISSING_ID = UUID("33333333-3333-4333-8333-333333333333")


@dataclass(frozen=True, slots=True)
class LocalKey:
    kid: str
    private_pem: bytes
    public_pem: bytes
    public_jwk: dict[str, Any]


def generate_rsa_key(kid: str) -> LocalKey:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    jwk: dict[str, Any] = json.loads(RSAAlgorithm.to_jwk(private_key.public_key()))
    jwk.update({"kid": kid, "use": "sig", "alg": "RS256"})
    return LocalKey(kid=kid, private_pem=private_pem, public_pem=public_pem, public_jwk=jwk)


def generate_ec_key(kid: str) -> LocalKey:
    private_key = ec.generate_private_key(ec.SECP256R1())
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    jwk: dict[str, Any] = json.loads(ECAlgorithm.to_jwk(private_key.public_key()))
    jwk.update({"kid": kid, "use": "sig", "alg": "ES256"})
    return LocalKey(kid=kid, private_pem=private_pem, public_pem=public_pem, public_jwk=jwk)


def make_token(
    key: LocalKey,
    *,
    sub: UUID | str = OWNER_ID,
    role: str = "owner",
    issuer: str = ISSUER,
    audience: str = AUDIENCE,
    expires_in: int = 3600,
    issued_at_offset: int = 0,
    not_before_offset: int | None = None,
    algorithm: str = "RS256",
    signing_material: bytes | str | None = None,
    kid: str | None = None,
    omit_claim: str | None = None,
) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": str(sub),
        "iss": issuer,
        "aud": audience,
        "iat": now + issued_at_offset,
        "exp": now + expires_in,
        "email": "user@retrochibi.in",
        # Deliberately present: the API must ignore token role claims.
        "role": role,
    }
    if not_before_offset is not None:
        payload["nbf"] = now + not_before_offset
    if omit_claim is not None:
        payload.pop(omit_claim, None)
    return jwt.encode(
        payload,
        signing_material if signing_material is not None else key.private_pem,
        algorithm=algorithm,
        headers={"kid": kid if kid is not None else key.kid},
    )


class FakeJwks:
    """In-memory JWKS endpoint; counts fetches so caching can be asserted."""

    def __init__(self, *keys: LocalKey) -> None:
        self._keys: dict[str, LocalKey] = {key.kid: key for key in keys}
        self.calls = 0

    def add(self, key: LocalKey) -> None:
        self._keys[key.kid] = key

    async def __call__(self, url: str) -> Mapping[str, Any]:
        self.calls += 1
        return {"keys": [key.public_jwk for key in self._keys.values()]}


def owner_profile() -> ProfileRecord:
    return ProfileRecord(
        id=OWNER_ID,
        email="owner@retrochibi.in",
        full_name="Retro Chibi Owner",
        role="owner",
        is_active=True,
    )


def staff_profile() -> ProfileRecord:
    return ProfileRecord(
        id=STAFF_ID,
        email="staff@retrochibi.in",
        full_name="Retro Chibi Staff",
        role="staff",
        is_active=True,
    )


class FakeProfileRepository:
    """In-memory `ProfileRepository`; no database or network is touched."""

    def __init__(self, *profiles: ProfileRecord) -> None:
        self.profiles: dict[UUID, ProfileRecord] = {profile.id: profile for profile in profiles}
        self.updates: list[tuple[UUID, str]] = []

    async def get_by_id(self, user_id: UUID) -> ProfileRecord | None:
        return self.profiles.get(user_id)

    async def update_full_name(self, user_id: UUID, full_name: str) -> ProfileRecord | None:
        profile = self.profiles.get(user_id)
        if profile is None:
            return None
        updated = replace(profile, full_name=full_name)
        self.profiles[user_id] = updated
        self.updates.append((user_id, full_name))
        return updated
