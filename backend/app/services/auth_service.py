"""Authentication and refresh-session service operations."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    normalize_email,
    verify_password,
)
from app.models.refresh_session import RefreshSession
from app.models.user import User


class EmailAlreadyExistsError(Exception):
    """Raised when registering with an email that is already taken."""


class InvalidCredentialsError(Exception):
    """Raised when login credentials do not match any user."""


class InvalidRefreshTokenError(Exception):
    """Raised when a refresh token is missing, invalid, expired, or revoked."""


def register_user(db: Session, email: str, password: str) -> User:
    """Create a new user with an Argon2-hashed password."""
    clean_email = normalize_email(email)

    existing = db.execute(
        select(User).where(User.email == clean_email)
    ).scalar_one_or_none()
    if existing is not None:
        raise EmailAlreadyExistsError("An account with this email already exists")

    user = User(
        email=clean_email,
        password_hash=hash_password(password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise EmailAlreadyExistsError(
            "An account with this email already exists"
        ) from exc

    db.refresh(user)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    """Validate email and password and return the matching user."""
    clean_email = normalize_email(email)
    user = db.execute(
        select(User).where(User.email == clean_email)
    ).scalar_one_or_none()

    if user is None or not verify_password(password, user.password_hash):
        raise InvalidCredentialsError("Invalid email or password")

    return user


def _build_refresh_session(user_id: uuid.UUID) -> tuple[str, RefreshSession]:
    raw_token = generate_refresh_token()
    expires_at = datetime.now(UTC) + timedelta(
        days=settings.refresh_token_expire_days
    )
    session = RefreshSession(
        user_id=user_id,
        token_hash=hash_refresh_token(raw_token),
        expires_at=expires_at,
    )
    return raw_token, session


def create_refresh_session(
    db: Session, user_id: uuid.UUID
) -> tuple[str, RefreshSession]:
    """Persist a new hashed refresh session and return ``(raw_token, session)``."""
    raw_token, session = _build_refresh_session(user_id)
    db.add(session)
    db.commit()
    db.refresh(session)
    return raw_token, session


def rotate_refresh_session(
    db: Session, raw_token: str | None
) -> tuple[User, str, RefreshSession]:
    """Validate an active refresh token, revoke it, and issue a new one."""
    if not raw_token:
        raise InvalidRefreshTokenError("Missing refresh token")

    token_hash = hash_refresh_token(raw_token)
    session = db.execute(
        select(RefreshSession).where(RefreshSession.token_hash == token_hash)
    ).scalar_one_or_none()

    if session is None:
        raise InvalidRefreshTokenError("Invalid refresh token")

    now = datetime.now(UTC)
    if session.revoked_at is not None:
        raise InvalidRefreshTokenError("Refresh token has been revoked")

    expires_at = session.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    if expires_at <= now:
        raise InvalidRefreshTokenError("Refresh token has expired")

    user = db.get(User, session.user_id)
    if user is None:
        raise InvalidRefreshTokenError("Invalid refresh token")

    session.revoked_at = now
    new_raw_token, new_session = _build_refresh_session(user.id)
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    return user, new_raw_token, new_session


def revoke_refresh_session(db: Session, raw_token: str | None) -> None:
    """Revoke the refresh session matching ``raw_token`` if it is still active."""
    if not raw_token:
        return

    token_hash = hash_refresh_token(raw_token)
    session = db.execute(
        select(RefreshSession).where(RefreshSession.token_hash == token_hash)
    ).scalar_one_or_none()

    if session is not None and session.revoked_at is None:
        session.revoked_at = datetime.now(UTC)
        db.commit()
