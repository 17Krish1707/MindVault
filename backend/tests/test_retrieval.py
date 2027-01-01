"""Unit tests for semantic retrieval filtering and edge cases."""

import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services import retrieval_service
from app.services.retrieval_service import retrieve_relevant_chunks


def test_retrieve_returns_empty_for_empty_documents_or_question() -> None:
    db = MagicMock()
    user_id = uuid.uuid4()

    assert retrieve_relevant_chunks(db, user_id, [], "question?") == []
    assert retrieve_relevant_chunks(db, user_id, [uuid.uuid4()], "   ") == []
    db.execute.assert_not_called()


def test_retrieve_filters_by_user_documents_and_limits_top_k(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(retrieval_service, "embed_query", lambda q: [0.1] * 384)
    doc_id = uuid.uuid4()
    chunk_id = uuid.uuid4()
    fake_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="notes.pdf",
        page_number=5,
        content="Relevant excerpt",
        distance=0.14,
    )

    db = MagicMock()
    db.execute.return_value.all.return_value = [fake_row]

    results = retrieve_relevant_chunks(
        db=db,
        user_id=uuid.uuid4(),
        document_ids=[doc_id],
        question="Find excerpt",
        top_k=3,
    )

    assert len(results) == 1
    assert results[0].chunk_id == chunk_id
    assert results[0].document_id == doc_id
    assert results[0].original_filename == "notes.pdf"
    assert results[0].page_number == 5
    assert results[0].distance == pytest.approx(0.14)

    # Verify compiled SQL enforces user_id, document_id IN, completed status, non-null embedding, and LIMIT.
    stmt = db.execute.call_args.args[0]
    sql_text = str(stmt)
    assert "documents.user_id =" in sql_text
    assert "documents.id IN" in sql_text
    assert "documents.status =" in sql_text
    assert "document_chunks.embedding IS NOT NULL" in sql_text
    assert "LIMIT" in sql_text
