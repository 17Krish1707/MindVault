"""Local filesystem storage service for uploaded PDF documents."""

import uuid
from pathlib import Path

from app.core.config import settings


class InvalidStorageKeyError(ValueError):
    """Raised when a storage key attempts path traversal or is invalid."""


def generate_storage_key(extension: str = ".pdf") -> str:
    """Generate a random UUID-based storage key independent of client filenames."""
    clean_ext = extension.lower().strip()
    if clean_ext and not clean_ext.startswith("."):
        clean_ext = f".{clean_ext}"
    return f"{uuid.uuid4().hex}{clean_ext}"


def resolve_storage_path(storage_key: str, base_dir: Path | None = None) -> Path:
    """Resolve ``storage_key`` safely inside ``base_dir``."""
    if not storage_key or "/" in storage_key or "\\" in storage_key:
        raise InvalidStorageKeyError("Invalid storage key")

    if Path(storage_key).name != storage_key or storage_key in {".", ".."}:
        raise InvalidStorageKeyError("Invalid storage key")

    root = (base_dir or settings.upload_dir).resolve()
    target = (root / storage_key).resolve()

    if not target.is_relative_to(root):
        raise InvalidStorageKeyError("Storage path escapes base directory")

    return target


def save_file(
    storage_key: str,
    data: bytes,
    base_dir: Path | None = None,
) -> Path:
    """Write file bytes to local storage outside public frontend directories."""
    target = resolve_storage_path(storage_key, base_dir)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return target


def delete_file(storage_key: str, base_dir: Path | None = None) -> None:
    """Delete a stored file if it exists."""
    target = resolve_storage_path(storage_key, base_dir)
    target.unlink(missing_ok=True)
