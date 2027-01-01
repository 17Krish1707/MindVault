"""SQLAlchemy 2.x declarative base for MindVault ORM models."""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Base class for all future SQLAlchemy ORM models."""
