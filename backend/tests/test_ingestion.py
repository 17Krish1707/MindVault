"""Tests for asynchronous Celery ingestion reliability, retries, and idempotency."""

import uuid
from unittest.mock import MagicMock

import pymupdf
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.models.user import User
from app.services import document_service
from app.services.document_service import (
    QUEUE_UNAVAILABLE_MESSAGE,
    PermanentIngestionError,
    TransientIngestionError,
    create_uploaded_document,
    enqueue_document_ingestion,
    mark_document_failed,
    process_document_ingestion,
)
from app.services.embedding_service import EmbeddingError
from app.workers import tasks


def _make_pdf_bytes(text: str = "Async PDF ingestion test content.") -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


def _create_user(db: Session, email: str = "worker_user@example.com") -> User:
    user = User(email=email, password_hash="$argon2id$placeholder")
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_enqueue_marks_failed_safely_when_broker_unavailable(
    db_session: Session,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "upload_dir", tmp_path)
    user = _create_user(db_session)
    doc = create_uploaded_document(
        db_session,
        user.id,
        "report.pdf",
        "application/pdf",
        _make_pdf_bytes(),
        enqueue=False,
    )

    mock_task = MagicMock()
    mock_task.delay.side_effect = ConnectionError("redis secret host down")
    monkeypatch.setattr(tasks, "ingest_document_task", mock_task)

    ok = enqueue_document_ingestion(db_session, doc)

    assert ok is False
    db_session.refresh(doc)
    assert doc.status == DocumentStatus.FAILED
    assert doc.error_message == QUEUE_UNAVAILABLE_MESSAGE
    assert "redis secret host" not in (doc.error_message or "")


def test_corrupted_pdf_raises_permanent_error_and_marks_failed(
    db_session: Session,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "upload_dir", tmp_path)
    user = _create_user(db_session, "corrupt_worker@example.com")
    doc = create_uploaded_document(
        db_session,
        user.id,
        "broken.pdf",
        "application/pdf",
        b"%PDF-1.4\ncorrupted content",
        enqueue=False,
    )

    with pytest.raises(PermanentIngestionError):
        process_document_ingestion(db_session, doc.id)

    mark_document_failed(db_session, doc.id, "Could not read PDF file")
    db_session.refresh(doc)
    assert doc.status == DocumentStatus.FAILED
    assert doc.error_message == "Could not read PDF file"


def test_embedding_failure_raises_transient_error_for_retry(
    db_session: Session,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "upload_dir", tmp_path)
    monkeypatch.setattr(
        document_service,
        "embed_texts",
        lambda texts: (_ for _ in ()).throw(EmbeddingError("temporary failure")),
    )
    user = _create_user(db_session, "retry_worker@example.com")
    doc = create_uploaded_document(
        db_session,
        user.id,
        "retry.pdf",
        "application/pdf",
        _make_pdf_bytes(),
        enqueue=False,
    )

    with pytest.raises(TransientIngestionError):
        process_document_ingestion(db_session, doc.id)

    # Must never mark document Completed when embeddings fail.
    db_session.refresh(doc)
    assert doc.status == DocumentStatus.PROCESSING
    assert db_session.execute(select(DocumentChunk)).all() == []


def test_ingestion_is_idempotent_on_duplicate_delivery_and_force(
    db_session: Session,
    tmp_path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "upload_dir", tmp_path)
    monkeypatch.setattr(
        document_service,
        "embed_texts",
        lambda texts: [[0.0] * settings.embedding_dimensions for _ in texts],
    )
    user = _create_user(db_session, "idem@example.com")
    doc = create_uploaded_document(
        db_session,
        user.id,
        "idem.pdf",
        "application/pdf",
        _make_pdf_bytes("Idempotent text content."),
        enqueue=False,
    )

    first = process_document_ingestion(db_session, doc.id)
    assert first["status"] == "completed"
    count_after_first = len(db_session.execute(select(DocumentChunk)).all())
    assert count_after_first == 1

    # Duplicate delivery skips redundant work.
    second = process_document_ingestion(db_session, doc.id, force=False)
    assert second == {"status": "skipped", "reason": "already_completed"}
    assert len(db_session.execute(select(DocumentChunk)).all()) == count_after_first

    # Forced retry replaces chunks cleanly with zero duplicates.
    third = process_document_ingestion(db_session, doc.id, force=True)
    assert third["status"] == "completed"
    assert len(db_session.execute(select(DocumentChunk)).all()) == count_after_first


def test_ingestion_skips_deleted_document(db_session: Session) -> None:
    outcome = process_document_ingestion(db_session, uuid.uuid4())
    assert outcome == {"status": "skipped", "reason": "document_not_found"}
