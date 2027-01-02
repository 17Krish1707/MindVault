"""Unit tests for hybrid retrieval (pgvector + FTS + identifiers + RRF + filtering)."""

import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services import retrieval_service
from app.services.generation_service import INSUFFICIENT_CONTEXT_ANSWER, generate_answer
from app.services.retrieval_service import (
    RetrievedChunk,
    extract_technical_identifiers,
    filter_relevant_chunks,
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
    identifier_score: float | None = None,
    vector_rank: int | None = None,
    keyword_rank: int | None = None,
    identifier_rank: int | None = None,
) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id or uuid.uuid4(),
        document_id=document_id or uuid.uuid4(),
        original_filename=filename,
        page_number=page_number,
        content=content,
        distance=distance,
        keyword_score=keyword_score,
        identifier_score=identifier_score,
        vector_rank=vector_rank,
        keyword_rank=keyword_rank,
        identifier_rank=identifier_rank,
    )


def test_retrieve_returns_empty_for_empty_documents_or_question() -> None:
    db = MagicMock()
    user_id = uuid.uuid4()

    assert retrieve_relevant_chunks(db, user_id, [], "question?") == []
    assert retrieve_relevant_chunks(db, user_id, [uuid.uuid4()], "   ") == []
    db.execute.assert_not_called()


def test_extract_technical_identifiers_handles_codes_acronyms_and_stopwords() -> None:
    assert extract_technical_identifiers("What causes MV-ERR-4091 and HTTP-429?") == [
        "MV-ERR-4091",
        "HTTP-429",
    ]
    assert extract_technical_identifiers("How should JWT_SECRET and task_acks_late be set?") == [
        "JWT_SECRET",
        "task_acks_late",
    ]
    assert extract_technical_identifiers("PostgreSQL MVCC with RPO and RTO") == [
        "MVCC",
        "RPO",
        "RTO",
    ]
    assert extract_technical_identifiers("When does the API return HTTP 429?") == ["429"]
    # Pure natural-language question with generic stopwords produces no identifiers.
    assert extract_technical_identifiers("How do we store user files safely?") == []
    # Deduplicates case-insensitively.
    assert extract_technical_identifiers("MVCC vs mvcc and MVCC") == ["MVCC"]


def test_retrieve_runs_vector_keyword_and_identifier_queries_with_isolation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(retrieval_service, "embed_query", lambda q: [0.1] * 384)
    doc_id = uuid.uuid4()
    chunk_id = uuid.uuid4()

    vector_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="ops.pdf",
        page_number=5,
        content="Error code MV-ERR-4091 triggers load shedding.",
        distance=0.45,
    )
    keyword_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="ops.pdf",
        page_number=5,
        content="Error code MV-ERR-4091 triggers load shedding.",
        keyword_score=0.42,
    )
    identifier_row = SimpleNamespace(
        id=chunk_id,
        document_id=doc_id,
        original_filename="ops.pdf",
        page_number=5,
        content="Error code MV-ERR-4091 triggers load shedding.",
        identifier_score=1,
    )

    vector_result = MagicMock()
    vector_result.all.return_value = [vector_row]
    keyword_result = MagicMock()
    keyword_result.all.return_value = [keyword_row]
    identifier_result = MagicMock()
    identifier_result.all.return_value = [identifier_row]

    db = MagicMock()
    db.execute.side_effect = [vector_result, keyword_result, identifier_result]

    results = retrieve_relevant_chunks(
        db=db,
        user_id=uuid.uuid4(),
        document_ids=[doc_id],
        question="What causes MV-ERR-4091?",
        top_k=3,
        rrf_k=60,
    )

    assert len(results) == 1
    assert results[0].chunk_id == chunk_id
    assert results[0].document_id == doc_id
    assert results[0].original_filename == "ops.pdf"
    assert results[0].page_number == 5
    assert results[0].vector_rank == 1
    assert results[0].keyword_rank == 1
    assert results[0].identifier_rank == 1
    assert results[0].rrf_score == pytest.approx(3.0 / 61.0)

    assert db.execute.call_count == 3
    vector_sql = str(db.execute.call_args_list[0].args[0])
    keyword_sql = str(db.execute.call_args_list[1].args[0])
    identifier_sql = str(db.execute.call_args_list[2].args[0])

    # Every retriever must enforce user ownership, selected documents, completed status, and LIMIT.
    for sql_text in (vector_sql, keyword_sql, identifier_sql):
        assert "documents.user_id =" in sql_text
        assert "documents.id IN" in sql_text
        assert "documents.status =" in sql_text
        assert "LIMIT" in sql_text

    assert "document_chunks.embedding IS NOT NULL" in vector_sql
    assert "websearch_to_tsquery" in keyword_sql
    assert "ts_rank_cd" in keyword_sql
    assert "document_chunks.search_vector @@" in keyword_sql
    assert "~*" in identifier_sql


def test_rrf_deduplicates_and_promotes_shared_candidates() -> None:
    doc_id = uuid.uuid4()
    c_distractor = _chunk(document_id=doc_id, filename="a.pdf", page_number=2, content="MV-ERR-4092", distance=0.35)
    c_target_vec = _chunk(document_id=doc_id, filename="a.pdf", page_number=1, content="MV-ERR-4091", distance=0.45)
    c_target_id = _chunk(
        chunk_id=c_target_vec.chunk_id,
        document_id=doc_id,
        filename="a.pdf",
        page_number=1,
        content="MV-ERR-4091",
        identifier_score=1.0,
    )

    fused = reciprocal_rank_fusion(
        vector_candidates=[c_distractor, c_target_vec],
        keyword_candidates=[],
        identifier_candidates=[c_target_id],
        rrf_k=60,
        top_k=2,
    )

    assert [c.chunk_id for c in fused] == [c_target_vec.chunk_id, c_distractor.chunk_id]
    assert fused[0].vector_rank == 2
    assert fused[0].identifier_rank == 1
    assert fused[0].rrf_score == pytest.approx((1.0 / 62.0) + (1.0 / 61.0))


def test_rrf_handles_empty_lists_and_respects_top_k() -> None:
    c1 = _chunk(distance=0.1)
    c2 = _chunk(distance=0.2)
    c3 = _chunk(keyword_score=0.5)

    assert reciprocal_rank_fusion([], [], [], rrf_k=60, top_k=5) == []

    vec_only = reciprocal_rank_fusion([c1, c2], [], [], rrf_k=60, top_k=1)
    assert [c.chunk_id for c in vec_only] == [c1.chunk_id]
    assert vec_only[0].keyword_rank is None
    assert vec_only[0].identifier_rank is None

    kw_only = reciprocal_rank_fusion([], [c3], [], rrf_k=60, top_k=5)
    assert [c.chunk_id for c in kw_only] == [c3.chunk_id]
    assert kw_only[0].vector_rank is None
    assert kw_only[0].distance is None


def test_filter_relevant_chunks_keeps_strong_signals_and_abstains_on_noise() -> None:
    c_semantic = _chunk(distance=0.52, vector_rank=1)
    c_noise = _chunk(distance=0.87, vector_rank=2)
    c_keyword_only = _chunk(distance=0.90, keyword_rank=1, keyword_score=0.3)
    c_identifier_only = _chunk(distance=None, identifier_rank=1, identifier_score=1.0)

    filtered = filter_relevant_chunks(
        [c_semantic, c_noise, c_keyword_only, c_identifier_only],
        max_vector_distance=0.72,
    )
    assert [c.chunk_id for c in filtered] == [
        c_semantic.chunk_id,
        c_keyword_only.chunk_id,
        c_identifier_only.chunk_id,
    ]

    # When all candidates are unrelated high-distance noise, abstain cleanly.
    all_noise = filter_relevant_chunks([c_noise], max_vector_distance=0.72)
    assert all_noise == []
    assert generate_answer("unrelated query?", all_noise) == INSUFFICIENT_CONTEXT_ANSWER


def test_retrieve_negative_query_returns_empty_when_filter_enabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(retrieval_service, "embed_query", lambda q: [0.1] * 384)
    noise_row = SimpleNamespace(
        id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        original_filename="ops.pdf",
        page_number=1,
        content="Database connection pooling",
        distance=0.88,
    )
    vector_result = MagicMock()
    vector_result.all.return_value = [noise_row]
    keyword_result = MagicMock()
    keyword_result.all.return_value = []

    db = MagicMock()
    db.execute.side_effect = [vector_result, keyword_result]

    results = retrieve_relevant_chunks(
        db=db,
        user_id=uuid.uuid4(),
        document_ids=[uuid.uuid4()],
        question="sourdough bread fermentation schedule",
        top_k=5,
        max_vector_distance=0.72,
    )
    assert results == []
