"""Synchronous SQLAlchemy 2.x engine and session factory."""

from sqlalchemy import URL, create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, settings


def build_database_url(cfg: Settings = settings) -> URL:
    """Build a PostgreSQL (psycopg 3) connection URL safely from settings."""
    return URL.create(
        drivername="postgresql+psycopg",
        username=cfg.postgres_user,
        password=cfg.postgres_password.get_secret_value(),
        host=cfg.postgres_host,
        port=cfg.postgres_port,
        database=cfg.postgres_db,
    )


engine = create_engine(
    build_database_url(),
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
)
