"""Unit tests for centralized backend configuration."""

from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.config import DEFAULT_CORS_ORIGINS, ENV_FILE, Settings

TEST_JWT_SECRET = "test-only-jwt-secret-key-at-least-32-bytes"


def test_env_file_points_to_repo_root() -> None:
    # backend/tests/test_config.py -> parents[2] is the repository root.
    expected_root = Path(__file__).resolve().parents[2]
    assert ENV_FILE == expected_root / ".env"


def test_settings_loads_values_from_env_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for var in (
        "POSTGRES_DB",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "POSTGRES_HOST",
        "POSTGRES_PORT",
        "REDIS_HOST",
        "REDIS_PORT",
        "JWT_SECRET_KEY",
        "CORS_ORIGINS",
    ):
        monkeypatch.delenv(var, raising=False)

    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "POSTGRES_DB=test_db",
                "POSTGRES_USER=test_user",
                "POSTGRES_PASSWORD=test_only_placeholder",
                "POSTGRES_PORT=5433",
                "REDIS_PORT=6380",
                f"JWT_SECRET_KEY={TEST_JWT_SECRET}",
            ]
        ),
        encoding="utf-8",
    )

    cfg = Settings(_env_file=env_file)

    assert cfg.postgres_db == "test_db"
    assert cfg.postgres_user == "test_user"
    assert cfg.postgres_password.get_secret_value() == "test_only_placeholder"
    assert "test_only_placeholder" not in repr(cfg)
    assert cfg.jwt_secret_key.get_secret_value() == TEST_JWT_SECRET
    assert TEST_JWT_SECRET not in repr(cfg)
    assert cfg.postgres_host == "localhost"
    assert cfg.postgres_port == 5433
    assert isinstance(cfg.postgres_port, int)
    assert cfg.redis_host == "localhost"
    assert cfg.redis_port == 6380
    assert isinstance(cfg.redis_port, int)
    assert cfg.cors_origins == DEFAULT_CORS_ORIGINS


def test_settings_defaults_when_optional_values_omitted(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for var in (
        "POSTGRES_DB",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "POSTGRES_HOST",
        "POSTGRES_PORT",
        "REDIS_HOST",
        "REDIS_PORT",
        "JWT_SECRET_KEY",
        "CORS_ORIGINS",
    ):
        monkeypatch.delenv(var, raising=False)

    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "POSTGRES_DB=test_db",
                "POSTGRES_USER=test_user",
                "POSTGRES_PASSWORD=test_only_placeholder",
                f"JWT_SECRET_KEY={TEST_JWT_SECRET}",
            ]
        ),
        encoding="utf-8",
    )

    cfg = Settings(_env_file=env_file)

    assert cfg.postgres_host == "localhost"
    assert cfg.postgres_port == 5432
    assert cfg.redis_host == "localhost"
    assert cfg.redis_port == 6379
    assert cfg.max_upload_size_mb == 20
    assert cfg.max_upload_size_bytes == 20 * 1024 * 1024
    assert cfg.cors_origins == [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ]


def test_os_env_vars_override_env_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "POSTGRES_DB=file_db",
                "POSTGRES_USER=file_user",
                "POSTGRES_PASSWORD=file_placeholder",
                "POSTGRES_PORT=5432",
                "REDIS_PORT=6379",
                f"JWT_SECRET_KEY={TEST_JWT_SECRET}",
            ]
        ),
        encoding="utf-8",
    )

    monkeypatch.setenv("POSTGRES_DB", "override_db")
    monkeypatch.setenv("POSTGRES_HOST", "db.internal")
    monkeypatch.setenv("POSTGRES_PORT", "5544")
    monkeypatch.setenv("REDIS_HOST", "redis.internal")
    monkeypatch.setenv("REDIS_PORT", "6688")

    cfg = Settings(_env_file=env_file)

    assert cfg.postgres_db == "override_db"
    assert cfg.postgres_user == "file_user"
    assert cfg.postgres_host == "db.internal"
    assert cfg.postgres_port == 5544
    assert cfg.redis_host == "redis.internal"
    assert cfg.redis_port == 6688


def test_invalid_port_raises_validation_error(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "POSTGRES_DB=test_db",
                "POSTGRES_USER=test_user",
                "POSTGRES_PASSWORD=test_only_placeholder",
                "POSTGRES_PORT=70000",
                f"JWT_SECRET_KEY={TEST_JWT_SECRET}",
            ]
        ),
        encoding="utf-8",
    )

    with pytest.raises(ValidationError):
        Settings(_env_file=env_file)
