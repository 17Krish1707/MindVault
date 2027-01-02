"""Hybrid document retrieval backed by pgvector, PostgreSQL FTS, and RRF."""

import uuid
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.services.embedding_service import embed_query


@dataclass(frozen=True)
class RetrievedChunk:
    """Single retrieved chunk with source metadata and retrieval diagnostics."""

    chunk_id: uuid.UUID
    document_id: uuid.UUID
    original_filename: str
    page_number: int
    content: str
    distance: float | None = None
    keyword_score: float | None = None
    rrf_score: float = 0.0
    vector_rank: int | None = None
    keyword_rank: int | None = None


def _compute_candidate_limit(top_k: int) -> int:
    """Compute how many candidates each retriever fetches before RRF fusion."""
    return max(top_k * settings.retrieval_candidate_multiplier, settings.retrieval_min_candidates)


def _retrieve_vector_candidates(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    candidate_limit: int,
) -> list[RetrievedChunk]:
    """Fetch top candidates using pgvector cosine distance."""
    query_vector = embed_query(question)
    distance_expr = DocumentChunk.embedding.cosine_distance(query_vector).label("distance")

    stmt = (
        select(
            DocumentChunk.id,
            DocumentChunk.document_id,
            Document.original_filename,
            DocumentChunk.page_number,
            DocumentChunk.content,
            distance_expr,
        )
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(
            Document.user_id == user_id,
            Document.id.in_(document_ids),
            Document.status == DocumentStatus.COMPLETED,
            DocumentChunk.embedding.is_not(None),
        )
        .order_by(distance_expr.asc(), DocumentChunk.id.asc())
        .limit(candidate_limit)
    )

    rows = db.execute(stmt).all()
    return [
        RetrievedChunk(
            chunk_id=row.id,
            document_id=row.document_id,
            original_filename=row.original_filename,
            page_number=row.page_number,
            content=row.content,
            distance=float(row.distance),
        )
        for row in rows
    ]


def _retrieve_keyword_candidates(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    candidate_limit: int,
) -> list[RetrievedChunk]:
    """Fetch top candidates using PostgreSQL full-text search (GIN + ts_rank_cd)."""
    ts_query = func.websearch_to_tsquery("english", question)
    rank_expr = func.ts_rank_cd(DocumentChunk.search_vector, ts_query).label("keyword_score")

    stmt = (
        select(
            DocumentChunk.id,
            DocumentChunk.document_id,
            Document.original_filename,
            DocumentChunk.page_number,
            DocumentChunk.content,
            rank_expr,
        )
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(
            Document.user_id == user_id,
            Document.id.in_(document_ids),
            Document.status == DocumentStatus.COMPLETED,
            DocumentChunk.search_vector.is_not(None),
            DocumentChunk.search_vector.op("@@")(ts_query),
        )
        .order_by(rank_expr.desc(), DocumentChunk.id.asc())
        .limit(candidate_limit)
    )

    rows = db.execute(stmt).all()
    return [
        RetrievedChunk(
            chunk_id=row.id,
            document_id=row.document_id,
            original_filename=row.original_filename,
            page_number=row.page_number,
            content=row.content,
            keyword_score=float(row.keyword_score),
        )
        for row in rows
    ]


def reciprocal_rank_fusion(
    vector_candidates: list[RetrievedChunk],
    keyword_candidates: list[RetrievedChunk],
    *,
    rrf_k: int | None = None,
    top_k: int | None = None,
) -> list[RetrievedChunk]:
    """Merge ranked candidate lists using Reciprocal Rank Fusion (RRF).

    Formula: score(d) = sum(1 / (k + rank_i(d))) across every list where ``d`` appears.
    Ranks are 1-indexed.
    """
    if not vector_candidates and not keyword_candidates:
        return []

    k = settings.rrf_k if rrf_k is None else rrf_k
    limit = settings.retrieval_top_k if top_k is None else top_k

    fused: dict[uuid.UUID, dict[str, object]] = {}

    for rank, chunk in enumerate(vector_candidates, start=1):
        entry = fused.setdefault(
            chunk.chunk_id,
            {
                "chunk_id": chunk.chunk_id,
                "document_id": chunk.document_id,
                "original_filename": chunk.original_filename,
                "page_number": chunk.page_number,
                "content": chunk.content,
                "distance": None,
                "keyword_score": None,
                "rrf_score": 0.0,
                "vector_rank": None,
                "keyword_rank": None,
            },
        )
        entry["distance"] = chunk.distance
        entry["vector_rank"] = rank
        entry["rrf_score"] = float(entry["rrf_score"]) + (1.0 / (k + rank))

    for rank, chunk in enumerate(keyword_candidates, start=1):
        entry = fused.setdefault(
            chunk.chunk_id,
            {
                "chunk_id": chunk.chunk_id,
                "document_id": chunk.document_id,
                "original_filename": chunk.original_filename,
                "page_number": chunk.page_number,
                "content": chunk.content,
                "distance": None,
                "keyword_score": None,
                "rrf_score": 0.0,
                "vector_rank": None,
                "keyword_rank": None,
            },
        )
        entry["keyword_score"] = chunk.keyword_score
        entry["keyword_rank"] = rank
        entry["rrf_score"] = float(entry["rrf_score"]) + (1.0 / (k + rank))

    def _sort_key(item: dict[str, object]) -> tuple[float, int, int, int, str]:
        v_rank = item["vector_rank"] if item["vector_rank"] is not None else 10**9
        k_rank = item["keyword_rank"] if item["keyword_rank"] is not None else 10**9
        best_rank = min(int(v_rank), int(k_rank))
        return (
            -float(item["rrf_score"]),
            best_rank,
            int(v_rank),
            int(k_rank),
            str(item["chunk_id"]),
        )

    ranked_items = sorted(fused.values(), key=_sort_key)[:limit]
    return [
        RetrievedChunk(
            chunk_id=item["chunk_id"],  # type: ignore[arg-type]
            document_id=item["document_id"],  # type: ignore[arg-type]
            original_filename=str(item["original_filename"]),
            page_number=int(item["page_number"]),
            content=str(item["content"]),
            distance=item["distance"],  # type: ignore[arg-type]
            keyword_score=item["keyword_score"],  # type: ignore[arg-type]
            rrf_score=float(item["rrf_score"]),
            vector_rank=item["vector_rank"],  # type: ignore[arg-type]
            keyword_rank=item["keyword_rank"],  # type: ignore[arg-type]
        )
        for item in ranked_items
    ]


def retrieve_vector_chunks(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    top_k: int | None = None,
) -> list[RetrievedChunk]:
    """Return top-K chunks using vector-only cosine similarity (baseline)."""
    clean_question = question.strip()
    if not document_ids or not clean_question:
        return []

    limit = settings.retrieval_top_k if top_k is None else top_k
    return _retrieve_vector_candidates(db, user_id, document_ids, clean_question, limit)


def retrieve_keyword_chunks(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    top_k: int | None = None,
) -> list[RetrievedChunk]:
    """Return top-K chunks using PostgreSQL full-text search only."""
    clean_question = question.strip()
    if not document_ids or not clean_question:
        return []

    limit = settings.retrieval_top_k if top_k is None else top_k
    return _retrieve_keyword_candidates(db, user_id, document_ids, clean_question, limit)


def retrieve_relevant_chunks(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    top_k: int | None = None,
    *,
    rrf_k: int | None = None,
) -> list[RetrievedChunk]:
    """Return top-K chunks using hybrid search (pgvector + PostgreSQL FTS + RRF)."""
    clean_question = question.strip()
    if not document_ids or not clean_question:
        return []

    limit = settings.retrieval_top_k if top_k is None else top_k
    candidate_limit = _compute_candidate_limit(limit)

    vector_candidates = _retrieve_vector_candidates(
        db, user_id, document_ids, clean_question, candidate_limit
    )
    keyword_candidates = _retrieve_keyword_candidates(
        db, user_id, document_ids, clean_question, candidate_limit
    )

    return reciprocal_rank_fusion(
        vector_candidates,
        keyword_candidates,
        rrf_k=rrf_k,
        top_k=limit,
    )
