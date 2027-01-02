"""Centralized environment-based configuration for the MindVault API."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> parents[3] is the repository root.
PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE = PROJECT_ROOT / ".env"

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
]


class Settings(BaseSettings):
    """Application settings loaded from OS environment variables and root .env."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # PostgreSQL
    postgres_db: str
    postgres_user: str
    postgres_password: SecretStr
    postgres_host: str = "localhost"
    postgres_port: int = Field(default=5432, ge=1, le=65535)

    # Redis & Celery
    redis_host: str = "localhost"
    redis_port: int = Field(default=6379, ge=1, le=65535)
    celery_broker_url: str | None = None
    celery_result_backend: str | None = None
    celery_task_max_retries: int = Field(default=3, ge=0, le=10)
    celery_retry_backoff_seconds: int = Field(default=5, ge=1, le=300)

    # Authentication
    jwt_secret_key: SecretStr = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = Field(default=15, ge=1, le=1440)
    refresh_token_expire_days: int = Field(default=7, ge=1, le=90)
    refresh_cookie_name: str = "mindvault_refresh_token"
    refresh_cookie_secure: bool = False
    refresh_cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    # Storage & Uploads
    upload_dir: Path = Field(default=PROJECT_ROOT / "backend" / "storage")
    max_upload_size_mb: int = Field(default=20, ge=1, le=200)

    # RAG, Embeddings & Chunking
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dimensions: int = Field(default=384, ge=1)
    chunk_target_tokens: int = Field(default=200, ge=50, le=2000)
    chunk_overlap_tokens: int = Field(default=30, ge=0, le=500)
    retrieval_top_k: int = Field(default=5, ge=1, le=20)
    retrieval_candidate_multiplier: int = Field(default=3, ge=1, le=10)
    retrieval_min_candidates: int = Field(default=20, ge=1, le=100)
    rrf_k: int = Field(default=60, ge=1, le=1000)
    retrieval_max_vector_distance: float = Field(default=0.72, ge=0.0, le=2.0)
    retrieval_enable_relevance_filter: bool = True

    # Gemini Generation (required only when answering questions)
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"

    # CORS
    cors_origins: list[str] = Field(
        default_factory=lambda: list(DEFAULT_CORS_ORIGINS)
    )

    @property
    def max_upload_size_bytes(self) -> int:
        """Maximum allowed upload size in bytes."""
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def resolved_celery_broker_url(self) -> str:
        """Redis broker URL for Celery."""
        return self.celery_broker_url or f"redis://{self.redis_host}:{self.redis_port}/0"

    @property
    def resolved_celery_result_backend(self) -> str:
        """Redis result backend URL for Celery."""
        return self.celery_result_backend or f"redis://{self.redis_host}:{self.redis_port}/1"


@lru_cache
def get_settings() -> Settings:
    """Return a single cached Settings instance for the application."""
    return Settings()


settings = get_settings()
