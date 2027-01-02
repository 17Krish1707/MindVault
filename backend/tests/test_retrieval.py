"""Unit tests for hybrid retrieval (pgvector + PostgreSQL FTS + RRF)."""

import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services import retrieval_service
from app.services.retrieval_service import (
    RetrievedChunk,
    reciprocal_rank_fusion,
    retrieve_relevant_chunks,
)


def _chunk(
    *,
    chunk_id: uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
    filename: str = "notes.pdf",
    page_number: int = 1,
    content: str = "excerpt",
    distance: float | None = None,
    keyword_score: float | None = None,
) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id or uuid.uuid4(),
        document_id=document_id or uuid.uuid4(),
        original_filename=filename,
        page_number=page_number,
        content=content,
        distance=distance,
        keyword_score=keyword_score,
    )


def test_retrieve_returns_empty_for_empty_documents_or_question() -> None:
    db = MagicMock()
    user_id = uuid.uuid4()

    assert retrieve_relevant_chunks(db, user_id, [], "question?") == []
    assert retrieve_relevant_chunks(db, user_id, [uuid.uuid4()], "   ") == []
    db.execute.assert_not_called()


def test_retrieve_runs_vector_and_keyword_queries_with_isolation_filters(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(retrieval_service, "embed_query", lambda q: [0.1] * 384)
    doc_id = uuid.uuid4()
    chunk_id = uuid.uuid4()

    vector_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="notes.pdf",
        page_number=5,
        content="Relevant excerpt about pgvector",
        distance=0.14,
    )
    keyword_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="notes.pdf",
        page_number=5,
        content="Relevant excerpt about pgvector",
        keyword_score=0.42,
    )

    vector_result = MagicMock()
    vector_result.all.return_value = [vector_row]
    keyword_result = MagicMock()
    keyword_result.all.return_value = [keyword_row]

    db = MagicMock()
    db.execute.side_effect = [vector_result, keyword_result]

    results = retrieve_relevant_chunks(
        db=db,
        user_id=uuid.uuid4(),
        document_ids=[doc_id],
        question="pgvector excerpt",
        top_k=3,
        rrf_k=60,
    )

    assert len(results) == 1
    assert results[0].chunk_id == chunk_id
    assert results[0].document_id == doc_id
    assert results[0].original_filename == "notes.pdf"
    assert results[0].page_number == 5
    assert results[0].distance == pytest.approx(0.14)
    assert results[0].keyword_score == pytest.approx(0.42)
    assert results[0].vector_rank == 1
    assert results[0].keyword_rank == 1
    assert results[0].rrf_score == pytest.approx(2.0 / 61.0)

    assert db.execute.call_count == 2
    vector_sql = str(db.execute.call_args_list[0].args[0])
    keyword_sql = str(db.execute.call_args_list[1].args[0])

    # Both retrievers must enforce user ownership, selected documents, completed status, and LIMIT.
    for sql_text in (vector_sql, keyword_sql):
        assert "documents.user_id =" in sql_text
        assert "documents.id IN" in sql_text
        assert "documents.status =" in sql_text
        assert "LIMIT" in sql_text

    assert "document_chunks.embedding IS NOT NULL" in vector_sql
    assert "websearch_to_tsquery" in keyword_sql
    assert "ts_rank_cd" in keyword_sql
    assert "document_chunks.search_vector @@" in keyword_sql


def test_rrf_deduplicates_and_promotes_shared_candidates() -> None:
    doc_id = uuid.uuid4()
    c_only_vec = _chunk(document_id=doc_id, filename="a.pdf", page_number=1, content="vec only", distance=0.10)
    c_shared = _chunk(document_id=doc_id, filename="a.pdf", page_number=2, content="both", distance=0.20)
    c_shared_kw = _chunk(
        chunk_id=c_shared.chunk_id,
        document_id=doc_id,
        filename="a.pdf",
        page_number=2,
        content="both",
        keyword_score=0.90,
    )
    c_only_kw = _chunk(document_id=doc_id, filename="b.pdf", page_number=3, content="kw only", keyword_score=0.70)

    fused = reciprocal_rank_fusion(
        vector_candidates=[c_only_vec, c_shared],
        keyword_candidates=[c_shared_kw, c_only_kw],
        rrf_k=60,
        top_k=3,
    )

    assert [c.chunk_id for c in fused] == [
        c_shared.chunk_id,
        c_only_vec.chunk_id,
        c_only_kw.chunk_id,
    ]
    shared_out = fused[0]
    assert shared_out.rrf_score == pytest.approx((1.0 / 62.0) + (1.0 / 61.0))
    assert shared_out.distance == pytest.approx(0.20)
    assert shared_out.keyword_score == pytest.approx(0.90)
    assert shared_out.vector_rank == 2
    assert shared_out.keyword_rank == 1
    assert shared_out.original_filename == "a.pdf"
    assert shared_out.page_number == 2


def test_rrf_handles_empty_lists_and_respects_top_k() -> None:
    c1 = _chunk(distance=0.1)
    c2 = _chunk(distance=0.2)
    c3 = _chunk(keyword_score=0.5)

    assert reciprocal_rank_fusion([], [], rrf_k=60, top_k=5) == []

    vec_only = reciprocal_rank_fusion([c1, c2], [], rrf_k=60, top_k=1)
    assert [c.chunk_id for c in vec_only] == [c1.chunk_id]
    assert vec_only[0].keyword_rank is None

    kw_only = reciprocal_rank_fusion([], [c3], rrf_k=60, top_k=5)
    assert [c.chunk_id for c in kw_only] == [c3.chunk_id]
    assert kw_only[0].vector_rank is None
    assert kw_only[0].distance is None
