"""Application settings loaded from the environment.

Secrets live only in the environment (`.env` locally, Render env vars in production).
`.env.example` contains placeholders only.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AppEnv = Literal["local", "test", "production"]

DEFAULT_CORS_ORIGINS = "http://localhost:3000"


def _normalize_origin(origin: str) -> str:
    return origin.strip().rstrip("/")


class Settings(BaseSettings):
    """Runtime configuration for the API."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Retro Chibi Inventory API"
    app_version: str = "0.1.0"
    app_env: AppEnv = "local"
    log_level: str = "info"

    database_url: str = "postgresql+asyncpg://postgres:postgres@127.0.0.1:54322/postgres"
    db_pool_size: int = Field(default=5, ge=1, le=20)
    db_max_overflow: int = Field(default=5, ge=0, le=20)
    db_pool_timeout_seconds: float = Field(default=10.0, gt=0)
    db_pool_recycle_seconds: int = Field(default=1800, gt=0)
    db_echo: bool = False

    cors_origins: str = DEFAULT_CORS_ORIGINS

    # Supabase Auth / JWT verification. The project URL is enough to derive the
    # JWKS URL and issuer; the explicit overrides exist for unusual deployments.
    supabase_url: str = ""
    supabase_jwks_url: str = ""
    supabase_jwt_issuer: str = ""
    supabase_jwt_audience: str = "authenticated"
    auth_jwks_cache_seconds: int = Field(default=300, ge=1)
    auth_clock_skew_seconds: int = Field(default=30, ge=0, le=60)

    # Supabase Auth admin operations (invites, bans). The service-role key is
    # never exposed to the browser and is only read by the admin adapter. It is
    # intentionally optional so the API starts and serves safe routes without it.
    supabase_service_role_key: SecretStr = SecretStr("")
    supabase_admin_timeout_seconds: float = Field(default=10.0, gt=0, le=30)
    web_app_url: str = "http://localhost:3000"

    # Supabase Storage (product images, later the business logo). The bucket is
    # public-read; only the backend service role writes. 1 GB is the storage budget.
    storage_bucket: str = "product-images"
    max_image_bytes: int = Field(default=1_048_576, ge=1024, le=1_048_576)
    storage_limit_bytes: int = Field(default=1_073_741_824, ge=1_048_576)
    supabase_storage_timeout_seconds: float = Field(default=10.0, gt=0, le=30)

    @field_validator("log_level")
    @classmethod
    def _validate_log_level(cls, value: str) -> str:
        level = value.strip().lower()
        allowed = {"debug", "info", "warning", "error", "critical"}
        if level not in allowed:
            raise ValueError(f"LOG_LEVEL must be one of {sorted(allowed)}")
        return level

    @field_validator("storage_bucket")
    @classmethod
    def _validate_storage_bucket(cls, value: str) -> str:
        bucket = value.strip()
        if not bucket:
            raise ValueError("STORAGE_BUCKET must not be empty")
        return bucket

    @model_validator(mode="after")
    def _validate_cors(self) -> Settings:
        origins = self.allowed_origins
        if not origins:
            raise ValueError("CORS_ORIGINS must contain at least one origin")
        if self.app_env == "production" and "*" in origins:
            raise ValueError("CORS_ORIGINS must not contain '*' in production")
        return self

    @model_validator(mode="after")
    def _validate_auth(self) -> Settings:
        if not self.supabase_jwt_audience.strip():
            raise ValueError("SUPABASE_JWT_AUDIENCE must not be empty")
        if self.is_production and not (self.resolved_jwt_issuer and self.resolved_jwks_url):
            raise ValueError(
                "SUPABASE_URL (or SUPABASE_JWKS_URL + SUPABASE_JWT_ISSUER) "
                "is required in production"
            )
        return self

    @property
    def allowed_origins(self) -> list[str]:
        """Comma-separated CORS allowlist, normalized and de-duplicated in order."""
        seen: set[str] = set()
        origins: list[str] = []
        for raw in self.cors_origins.split(","):
            origin = _normalize_origin(raw)
            if origin and origin not in seen:
                seen.add(origin)
                origins.append(origin)
        return origins

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def resolved_jwks_url(self) -> str:
        """Explicit JWKS URL, or the Supabase project's well-known JWKS endpoint."""
        explicit = self.supabase_jwks_url.strip().rstrip("/")
        if explicit:
            return explicit
        base = self.supabase_url.strip().rstrip("/")
        if base:
            return f"{base}/auth/v1/.well-known/jwks.json"
        return ""

    @property
    def resolved_jwt_issuer(self) -> str:
        """Explicit issuer, or the Supabase project's auth issuer."""
        explicit = self.supabase_jwt_issuer.strip().rstrip("/")
        if explicit:
            return explicit
        base = self.supabase_url.strip().rstrip("/")
        if base:
            return f"{base}/auth/v1"
        return ""

    @property
    def invite_redirect_url(self) -> str:
        """Where the Supabase invite email sends the user after verification."""
        return f"{self.web_app_url.strip().rstrip('/')}/invite"

    @property
    def docs_enabled(self) -> bool:
        """OpenAPI docs are a local/dev convenience and never exposed in production."""
        return not self.is_production

    @property
    def database_url_redacted(self) -> str:
        """Safe representation of the database target for diagnostics."""
        try:
            scheme, _, remainder = self.database_url.partition("://")
            _, _, host_part = remainder.rpartition("@")
            host = host_part or "unknown"
        except ValueError:  # pragma: no cover - defensive only
            return "unknown"
        return f"{scheme}://***@{host}"


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings instance."""
    return Settings()
