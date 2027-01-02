"""Shared pytest fixtures providing isolated DB and temporary upload storage."""

import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pgvector.sqlalchemy import Vector
from sqlalchemy import JSON, Computed, String, Text, create_engine, event
from sqlalchemy.dialects.postgresql import TSVECTOR, UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401 - register all ORM tables
from app.core.config import settings
from app.db.base import Base
from app.db.dependencies import get_db
from app.main import app


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):  # type: ignore[no-untyped-def]
    return compiler.visit_VARCHAR(String(36), **kw)


@compiles(Vector, "sqlite")
def _compile_vector_sqlite(type_, compiler, **kw):  # type: ignore[no-untyped-def]
    return compiler.visit_JSON(JSON(), **kw)


@compiles(TSVECTOR, "sqlite")
def _compile_tsvector_sqlite(type_, compiler, **kw):  # type: ignore[no-untyped-def]
    return compiler.visit_TEXT(Text(), **kw)


@compiles(Computed, "sqlite")
def _compile_computed_sqlite(element, compiler, **kw):  # type: ignore[no-untyped-def]
    # PostgreSQL-only full-text expression (to_tsvector) is omitted on SQLite unit tests.
    return ""


def _bind_sqlite_uuid_adapter() -> None:
    """Allow PostgreSQL UUID(as_uuid=True) columns to round-trip on SQLite."""
    from sqlalchemy.dialects.postgresql import UUID

    original_processor = UUID.bind_processor
    original_result = UUID.result_processor

    def _patched_bind(self, dialect):  # type: ignore[no-untyped-def]
        if dialect.name == "sqlite":
            def process(value):  # type: ignore[no-untyped-def]
                if value is None:
                    return None
                return str(value)

            return process
        return original_processor(self, dialect)

    def _patched_result(self, dialect, coltype):  # type: ignore[no-untyped-def]
        if dialect.name == "sqlite":
            def process(value):  # type: ignore[no-untyped-def]
                if value is None:
                    return None
                return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))

            return process
        return original_result(self, dialect, coltype)

    UUID.bind_processor = _patched_bind  # type: ignore[method-assign]
    UUID.result_processor = _patched_result  # type: ignore[method-assign]


_bind_sqlite_uuid_adapter()


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    """Provide a fresh isolated in-memory SQLite session with foreign keys enabled."""
    test_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(test_engine, "connect")
    def _enable_sqlite_fks(dbapi_connection, _connection_record) -> None:  # type: ignore[no-untyped-def]
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=test_engine)
    TestingSessionLocal = sessionmaker(
        bind=test_engine,
        autocommit=False,
        autoflush=False,
    )
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=test_engine)
        test_engine.dispose()


@pytest.fixture()
def api_client(
    db_session: Session,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to isolated DB and temporary storage."""
    monkeypatch.setattr(settings, "upload_dir", tmp_path / "storage")

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
