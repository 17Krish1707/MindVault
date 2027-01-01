"""Tests for conversations, document ownership, RAG Q&A, citations, and atomicity."""

import uuid

import pymupdf
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.conversation import Message
from app.services import conversation_service, document_service
from app.services.generation_service import GenerationError
from app.services.retrieval_service import RetrievedChunk


def _fake_embed_texts(texts: list[str]) -> list[list[float]]:
    return [[0.0] * settings.embedding_dimensions for _ in texts]


def _make_pdf_bytes(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


def _register_and_login(client: TestClient, email: str) -> dict[str, str]:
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


def _upload_doc(
    client: TestClient,
    headers: dict[str, str],
    filename: str,
    text: str,
) -> dict:
    resp = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": (filename, _make_pdf_bytes(text), "application/pdf")},
    )
    assert resp.status_code == 202
    return resp.json()


def test_conversation_creation_and_ownership_validation(
    api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        document_service,
        "enqueue_document_ingestion",
        lambda db, doc, *, force=False: True,
    )
    alice_headers = _register_and_login(api_client, "alice@example.com")
    bob_headers = _register_and_login(api_client, "bob@example.com")

    alice_doc = _upload_doc(api_client, alice_headers, "alice.pdf", "Alice content")

    # Bob cannot attach Alice's document to a conversation.
    forbidden_resp = api_client.post(
        "/api/conversations",
        headers=bob_headers,
        json={"title": "Steal", "document_ids": [alice_doc["id"]]},
    )
    assert forbidden_resp.status_code == 400

    # Alice creates a valid conversation.
    create_resp = api_client.post(
        "/api/conversations",
        headers=alice_headers,
        json={"title": "Research Chat", "document_ids": [alice_doc["id"]]},
    )
    assert create_resp.status_code == 201
    conv_id = create_resp.json()["id"]

    # Bob cannot read Alice's conversation.
    assert api_client.get(f"/api/conversations/{conv_id}", headers=bob_headers).status_code == 404
    assert api_client.get("/api/conversations", headers=bob_headers).json() == []
    assert len(api_client.get("/api/conversations", headers=alice_headers).json()) == 1


def test_ask_question_persists_messages_and_citations(
    api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        document_service,
        "enqueue_document_ingestion",
        lambda db, doc, *, force=False: True,
    )
    headers = _register_and_login(api_client, "qa@example.com")
    doc = _upload_doc(api_client, headers, "guide.pdf", "MindVault uses pgvector.")

    conv_resp = api_client.post(
        "/api/conversations",
        headers=headers,
        json={"title": "QA", "document_ids": [doc["id"]]},
    )
    conv_id = conv_resp.json()["id"]

    retrieved_chunk = RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=uuid.UUID(doc["id"]),
        original_filename="guide.pdf",
        page_number=2,
        content="MindVault uses pgvector.",
        distance=0.05,
    )
    monkeypatch.setattr(
        conversation_service,
        "retrieve_relevant_chunks",
        lambda **kwargs: [retrieved_chunk],
    )
    monkeypatch.setattr(
        conversation_service,
        "generate_answer",
        lambda question, chunks: "MindVault uses pgvector for vector search.",
    )

    msg_resp = api_client.post(
        f"/api/conversations/{conv_id}/messages",
        headers=headers,
        json={"question": "What does MindVault use?"},
    )
    assert msg_resp.status_code == 201
    body = msg_resp.json()
    assert body["assistant_message"]["content"] == "MindVault uses pgvector for vector search."
    assert len(body["citations"]) == 1
    assert body["citations"][0] == {
        "document_id": doc["id"],
        "original_filename": "guide.pdf",
        "page_number": 2,
        "chunk_id": str(retrieved_chunk.chunk_id),
        "excerpt": "MindVault uses pgvector.",
    }

    detail_resp = api_client.get(f"/api/conversations/{conv_id}", headers=headers)
    assert detail_resp.status_code == 200
    assert len(detail_resp.json()["messages"]) == 2


def test_ask_question_does_not_persist_partial_state_on_llm_failure(
    api_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        document_service,
        "enqueue_document_ingestion",
        lambda db, doc, *, force=False: True,
    )
    headers = _register_and_login(api_client, "atomic@example.com")
    doc = _upload_doc(api_client, headers, "atomic.pdf", "Some text.")

    conv_resp = api_client.post(
        "/api/conversations",
        headers=headers,
        json={"title": "Atomic", "document_ids": [doc["id"]]},
    )
    conv_id = conv_resp.json()["id"]

    monkeypatch.setattr(
        conversation_service,
        "retrieve_relevant_chunks",
        lambda **kwargs: [],
    )

    def _boom(question, chunks):
        raise GenerationError("Answer generation is not configured on the server")

    monkeypatch.setattr(conversation_service, "generate_answer", _boom)

    resp = api_client.post(
        f"/api/conversations/{conv_id}/messages",
        headers=headers,
        json={"question": "Will this fail cleanly?"},
    )
    assert resp.status_code == 503
    assert db_session.execute(select(Message)).all() == []
