"""Tests for authentication registration, login, JWTs, refresh rotation, and logout."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_refresh_token, verify_password
from app.models.refresh_session import RefreshSession
from app.models.user import User


def _register_user(
    client: TestClient,
    email: str = "alice@example.com",
    password: str = "StrongPass123!",
):
    return client.post(
        "/api/auth/register",
        json={"email": email, "password": password},
    )


def test_register_creates_user_with_argon2_hash(
    api_client: TestClient, db_session: Session
) -> None:
    response = _register_user(api_client, email="  Alice@Example.COM  ")

    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "alice@example.com"
    assert "password" not in body
    assert "password_hash" not in body

    user = db_session.execute(
        select(User).where(User.email == "alice@example.com")
    ).scalar_one()
    assert user.password_hash != "StrongPass123!"
    assert user.password_hash.startswith("$argon2")
    assert verify_password("StrongPass123!", user.password_hash) is True


def test_register_rejects_duplicate_email(api_client: TestClient) -> None:
    first = _register_user(api_client, email="dup@example.com")
    second = _register_user(api_client, email="DUP@example.com")

    assert first.status_code == 201
    assert second.status_code == 409


def test_login_issues_access_token_and_httponly_cookie(
    api_client: TestClient, db_session: Session
) -> None:
    _register_user(api_client)

    response = api_client.post(
        "/api/auth/login",
        json={"email": "ALICE@example.com", "password": "StrongPass123!"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert isinstance(body["access_token"], str)
    assert body["expires_in"] > 0
    assert body["user"]["email"] == "alice@example.com"
    assert "refresh_token" not in body

    set_cookie = response.headers.get("set-cookie", "").lower()
    assert settings.refresh_cookie_name.lower() in set_cookie
    assert "httponly" in set_cookie

    raw_cookie = api_client.cookies.get(settings.refresh_cookie_name)
    assert raw_cookie is not None
    stored = db_session.execute(select(RefreshSession)).scalar_one()
    assert stored.token_hash != raw_cookie
    assert stored.token_hash == hash_refresh_token(raw_cookie)


def test_login_rejects_invalid_credentials(api_client: TestClient) -> None:
    _register_user(api_client)

    wrong_pw = api_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "WrongPassword!"},
    )
    unknown_user = api_client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "StrongPass123!"},
    )

    assert wrong_pw.status_code == 401
    assert unknown_user.status_code == 401


def test_me_endpoint_enforces_bearer_token(api_client: TestClient) -> None:
    _register_user(api_client)
    login_resp = api_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "StrongPass123!"},
    )
    access_token = login_resp.json()["access_token"]

    ok_resp = api_client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    missing_resp = api_client.get("/api/auth/me")
    invalid_resp = api_client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer not-a-valid-token"},
    )

    assert ok_resp.status_code == 200
    assert ok_resp.json()["email"] == "alice@example.com"
    assert missing_resp.status_code == 401
    assert invalid_resp.status_code == 401


def test_refresh_rotates_token_and_rejects_reused_token(
    api_client: TestClient, db_session: Session
) -> None:
    _register_user(api_client)
    api_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "StrongPass123!"},
    )
    first_raw_cookie = api_client.cookies.get(settings.refresh_cookie_name)
    assert first_raw_cookie is not None

    refresh_resp = api_client.post("/api/auth/refresh")
    assert refresh_resp.status_code == 200
    second_raw_cookie = api_client.cookies.get(settings.refresh_cookie_name)
    assert second_raw_cookie is not None
    assert second_raw_cookie != first_raw_cookie

    old_session = db_session.execute(
        select(RefreshSession).where(
            RefreshSession.token_hash == hash_refresh_token(first_raw_cookie)
        )
    ).scalar_one()
    assert old_session.revoked_at is not None

    # Replaying the revoked token must fail.
    api_client.cookies.set(settings.refresh_cookie_name, first_raw_cookie)
    replay_resp = api_client.post("/api/auth/refresh")
    assert replay_resp.status_code == 401


def test_refresh_rejects_expired_session(
    api_client: TestClient, db_session: Session
) -> None:
    _register_user(api_client)
    api_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "StrongPass123!"},
    )
    session = db_session.execute(select(RefreshSession)).scalar_one()
    session.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db_session.commit()

    resp = api_client.post("/api/auth/refresh")
    assert resp.status_code == 401


def test_logout_revokes_session_and_clears_cookie(
    api_client: TestClient, db_session: Session
) -> None:
    _register_user(api_client)
    api_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "StrongPass123!"},
    )
    raw_cookie = api_client.cookies.get(settings.refresh_cookie_name)
    assert raw_cookie is not None

    logout_resp = api_client.post("/api/auth/logout")
    assert logout_resp.status_code == 200

    session = db_session.execute(
        select(RefreshSession).where(
            RefreshSession.token_hash == hash_refresh_token(raw_cookie)
        )
    ).scalar_one()
    assert session.revoked_at is not None

    # Refresh after logout must fail.
    refresh_resp = api_client.post("/api/auth/refresh")
    assert refresh_resp.status_code == 401
