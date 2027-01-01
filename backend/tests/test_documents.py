"""Tests for PDF upload (async enqueue), extraction, ownership, preview, and deletion."""

import uuid

import pymupdf
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk
from app.services import document_service
from app.services.document_service import process_document_ingestion
from app.services.pdf_service import extract_pages_from_bytes


def _fake_embed_texts(texts: list[str]) -> list[list[float]]:
    return [[0.0] * settings.embedding_dimensions for _ in texts]


def _make_pdf_bytes(pages: list[str]) -> bytes:
    """Create a real in-memory PDF with one page per entry in ``pages``."""
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        if text:
            page.insert_text((72, 72), text)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _auth_headers(client: TestClient, email: str) -> dict[str, str]:
    client.post(
        "/api/auth/register",
        json={"email": email, "password": "StrongPass123!"},
    )
    login_resp = client.post(
        "/api/auth/login",
        json={"email": email, "password": "StrongPass123!"},
    )
    token = login_resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _stub_enqueue(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, bool]]:
    queued: list[tuple[str, bool]] = []

    def _fake_enqueue(db: Session, document: Document, *, force: bool = False) -> bool:
        queued.append((str(document.id), force))
        return True

    monkeypatch.setattr(document_service, "enqueue_document_ingestion", _fake_enqueue)
    return queued


def test_pdf_extraction_preserves_page_numbers_and_empty_pages() -> None:
    pdf_bytes = _make_pdf_bytes(["First page content", "", "Third page content"])
    pages = extract_pages_from_bytes(pdf_bytes)

    assert len(pages) == 3
    assert pages[0].page_number == 1
    assert "First page content" in pages[0].text
    assert pages[1].page_number == 2
    assert pages[1].text == ""
    assert pages[2].page_number == 3
    assert "Third page content" in pages[2].text


def test_upload_valid_pdf_enqueues_job_and_worker_indexes(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queued = _stub_enqueue(monkeypatch)
    monkeypatch.setattr(document_service, "embed_texts", _fake_embed_texts)
    headers = _auth_headers(api_client, "owner@example.com")
    pdf_bytes = _make_pdf_bytes(["Alpha page.", "", "Beta page."])

    response = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("../evil/path/research.pdf", pdf_bytes, "application/pdf")},
    )

    assert response.status_code == 202
    body = response.json()
    assert body["original_filename"] == "research.pdf"
    assert body["status"] == "pending"
    assert body["file_size"] == len(pdf_bytes)
    assert "storage_key" not in body
    assert queued == [(body["id"], False)]

    doc = db_session.execute(select(Document)).scalar_one()
    assert (settings.upload_dir / doc.storage_key).exists()

    result = process_document_ingestion(db_session, uuid.UUID(body["id"]))
    assert result == {"status": "completed", "chunks": "2"}
    db_session.refresh(doc)
    assert doc.status.value == "completed"

    chunks = list(
        db_session.execute(
            select(DocumentChunk)
            .where(DocumentChunk.document_id == doc.id)
            .order_by(DocumentChunk.chunk_index)
        )
        .scalars()
        .all()
    )
    assert len(chunks) == 2
    assert chunks[0].page_number == 1
    assert chunks[1].page_number == 3
    assert chunks[0].embedding is not None
    assert len(chunks[0].embedding) == settings.embedding_dimensions


def test_reindex_enqueues_forced_job_and_replaces_chunks_without_duplicates(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queued = _stub_enqueue(monkeypatch)
    monkeypatch.setattr(document_service, "embed_texts", _fake_embed_texts)
    headers = _auth_headers(api_client, "reindex@example.com")
    pdf_bytes = _make_pdf_bytes(["Page one text.", "Page two text."])

    upload_resp = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("reindex.pdf", pdf_bytes, "application/pdf")},
    )
    doc_id = upload_resp.json()["id"]
    process_document_ingestion(db_session, uuid.UUID(doc_id))

    reindex_resp = api_client.post(
        f"/api/documents/{doc_id}/reindex",
        headers=headers,
    )
    assert reindex_resp.status_code == 202
    assert reindex_resp.json()["status"] == "pending"
    assert queued[-1] == (doc_id, True)

    process_document_ingestion(db_session, uuid.UUID(doc_id), force=True)
    chunks = list(db_session.execute(select(DocumentChunk)).scalars().all())
    assert len(chunks) == 2


def test_upload_rejects_invalid_file_type_and_empty_file(
    api_client: TestClient,
) -> None:
    headers = _auth_headers(api_client, "validator@example.com")

    bad_ext = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    empty_file = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )
    fake_pdf = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
    )

    assert bad_ext.status_code == 400
    assert empty_file.status_code == 400
    assert fake_pdf.status_code == 400


def test_upload_rejects_oversized_file(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = _auth_headers(api_client, "size@example.com")
    monkeypatch.setattr(settings, "max_upload_size_mb", 1)
    oversized = b"%PDF-1.4\n" + b"0" * (1024 * 1024 + 10)

    response = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("big.pdf", oversized, "application/pdf")},
    )

    assert response.status_code == 413


def test_document_listing_and_ownership_enforcement(
    api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_enqueue(monkeypatch)
    alice_headers = _auth_headers(api_client, "alice@example.com")
    bob_headers = _auth_headers(api_client, "bob@example.com")

    pdf_bytes = _make_pdf_bytes(["Alice private research"])
    upload_resp = api_client.post(
        "/api/documents/upload",
        headers=alice_headers,
        files={"file": ("alice.pdf", pdf_bytes, "application/pdf")},
    )
    doc_id = upload_resp.json()["id"]

    alice_list = api_client.get("/api/documents", headers=alice_headers)
    bob_list = api_client.get("/api/documents", headers=bob_headers)
    bob_get = api_client.get(f"/api/documents/{doc_id}", headers=bob_headers)
    bob_delete = api_client.delete(f"/api/documents/{doc_id}", headers=bob_headers)
    bob_retry = api_client.post(f"/api/documents/{doc_id}/retry", headers=bob_headers)
    unauth_get = api_client.get("/api/documents")

    assert alice_list.status_code == 200
    assert len(alice_list.json()) == 1
    assert bob_list.status_code == 200
    assert bob_list.json() == []
    assert bob_get.status_code == 404
    assert bob_delete.status_code == 404
    assert bob_retry.status_code == 404
    assert unauth_get.status_code == 401


def test_delete_document_removes_record_chunks_and_file(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_enqueue(monkeypatch)
    monkeypatch.setattr(document_service, "embed_texts", _fake_embed_texts)
    headers = _auth_headers(api_client, "deleter@example.com")
    pdf_bytes = _make_pdf_bytes(["To be deleted"])

    upload_resp = api_client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("delete_me.pdf", pdf_bytes, "application/pdf")},
    )
    doc_id = upload_resp.json()["id"]
    process_document_ingestion(db_session, uuid.UUID(doc_id))

    doc = db_session.execute(select(Document)).scalar_one()
    stored_path = settings.upload_dir / doc.storage_key
    assert stored_path.exists()

    delete_resp = api_client.delete(f"/api/documents/{doc_id}", headers=headers)
    assert delete_resp.status_code == 204
    assert not stored_path.exists()
    assert db_session.execute(select(Document)).scalar_one_or_none() is None
    assert db_session.execute(select(DocumentChunk)).all() == []


def test_document_file_preview_auth_ownership_and_missing_cases(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _stub_enqueue(monkeypatch)
    alice_headers = _auth_headers(api_client, "pdf_alice@example.com")
    bob_headers = _auth_headers(api_client, "pdf_bob@example.com")
    pdf_bytes = _make_pdf_bytes(["Secure inline PDF content"])

    upload_resp = api_client.post(
        "/api/documents/upload",
        headers=alice_headers,
        files={"file": ("secure.pdf", pdf_bytes, "application/pdf")},
    )
    doc_id = upload_resp.json()["id"]

    assert api_client.get(f"/api/documents/{doc_id}/file").status_code == 401

    ok_resp = api_client.get(f"/api/documents/{doc_id}/file", headers=alice_headers)
    assert ok_resp.status_code == 200
    assert ok_resp.headers["content-type"].startswith("application/pdf")
    assert "inline" in ok_resp.headers.get("content-disposition", "").lower()
    assert ok_resp.content == pdf_bytes
    assert str(settings.upload_dir) not in str(ok_resp.headers)

    assert (
        api_client.get(f"/api/documents/{doc_id}/file", headers=bob_headers).status_code
        == 404
    )

    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (
        api_client.get(
            f"/api/documents/{missing_id}/file", headers=alice_headers
        ).status_code
        == 404
    )

    doc = db_session.execute(select(Document)).scalar_one()
    (settings.upload_dir / doc.storage_key).unlink()
    missing_file_resp = api_client.get(
        f"/api/documents/{doc_id}/file", headers=alice_headers
    )
    assert missing_file_resp.status_code == 404
    assert str(settings.upload_dir) not in missing_file_resp.text
