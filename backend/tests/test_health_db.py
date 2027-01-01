"""Isolated unit tests for the GET /health/db endpoint."""

from collections.abc import Generator
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.db.dependencies import get_db
from app.main import app

client = TestClient(app)


def _make_override(fake_session: MagicMock):
    def override_get_db() -> Generator[MagicMock, None, None]:
        yield fake_session

    return override_get_db


def test_database_health_check_returns_connected() -> None:
    fake_session = MagicMock()
    fake_session.execute.return_value.scalar.return_value = 1

    app.dependency_overrides[get_db] = _make_override(fake_session)
    try:
        response = client.get("/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == {
        "status": "healthy",
        "database": "connected",
    }
    fake_session.execute.assert_called_once()


def test_database_health_check_returns_503_on_sqlalchemy_error() -> None:
    fake_session = MagicMock()
    fake_session.execute.side_effect = OperationalError(
        "SELECT 1",
        params={},
        orig=Exception("secret-internal-host-details"),
    )

    app.dependency_overrides[get_db] = _make_override(fake_session)
    try:
        response = client.get("/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
    assert "secret-internal-host-details" not in response.text


def test_database_health_check_returns_503_on_unexpected_result() -> None:
    fake_session = MagicMock()
    fake_session.execute.return_value.scalar.return_value = None

    app.dependency_overrides[get_db] = _make_override(fake_session)
    try:
        response = client.get("/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
