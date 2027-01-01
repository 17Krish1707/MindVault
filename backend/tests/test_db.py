"""Unit tests for the synchronous SQLAlchemy database foundation."""

from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr
from sqlalchemy import URL
from sqlalchemy.orm import DeclarativeBase

from app.core.config import Settings
from app.db import dependencies
from app.db.base import Base
from app.db.session import SessionLocal, build_database_url, engine


def _make_settings(password: str = "test_only_placeholder") -> Settings:
    return Settings(
        _env_file=None,
        postgres_db="test_db",
        postgres_user="test_user",
        postgres_password=SecretStr(password),
        postgres_host="db.local",
        postgres_port=5433,
        redis_host="redis.local",
        redis_port=6380,
        jwt_secret_key=SecretStr("test-only-jwt-secret-key-at-least-32-bytes"),
    )


def test_build_database_url_uses_settings() -> None:
    cfg = _make_settings()
    url = build_database_url(cfg)

    assert isinstance(url, URL)
    assert url.drivername == "postgresql+psycopg"
    assert url.username == "test_user"
    assert url.password == "test_only_placeholder"
    assert url.host == "db.local"
    assert url.port == 5433
    assert url.database == "test_db"
    # Default string rendering masks the password.
    assert "test_only_placeholder" not in str(url)


def test_build_database_url_handles_special_password_characters() -> None:
    special_password = "p@ss:w/ord#1%2?3"
    cfg = _make_settings(password=special_password)
    url = build_database_url(cfg)

    assert url.password == special_password
    rendered = url.render_as_string(hide_password=False)
    assert "p%40ss%3Aw%2Ford%231%252%3F3" in rendered
    assert url.port == 5433
    assert url.host == "db.local"


def test_engine_enables_pool_pre_ping() -> None:
    assert engine.pool._pre_ping is True


def test_session_factory_configuration() -> None:
    assert SessionLocal.kw.get("bind") is engine
    assert SessionLocal.kw.get("autocommit") is False
    assert SessionLocal.kw.get("autoflush") is False


def test_get_db_yields_and_closes_session(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_session = MagicMock()
    monkeypatch.setattr(dependencies, "SessionLocal", lambda: fake_session)

    generator = dependencies.get_db()
    yielded = next(generator)

    assert yielded is fake_session
    fake_session.close.assert_not_called()

    with pytest.raises(StopIteration):
        next(generator)

    fake_session.close.assert_called_once()


def test_get_db_closes_session_on_exception(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_session = MagicMock()
    monkeypatch.setattr(dependencies, "SessionLocal", lambda: fake_session)

    generator = dependencies.get_db()
    next(generator)

    with pytest.raises(RuntimeError, match="boom"):
        generator.throw(RuntimeError("boom"))

    fake_session.close.assert_called_once()


def test_base_is_declarative_base() -> None:
    assert issubclass(Base, DeclarativeBase)
