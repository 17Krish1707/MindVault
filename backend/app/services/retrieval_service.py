"""Semantic retrieval service backed by PostgreSQL pgvector cosine distance."""

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.services.embedding_service import embed_query


@dataclass(frozen=True)
class RetrievedChunk:
    """Single retrieved chunk with source metadata for grounding and citations."""

    chunk_id: uuid.UUID
    document_id: uuid.UUID
    original_filename: str
    page_number: int
    content: str
    distance: float


def retrieve_relevant_chunks(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    question: str,
    top_k: int | None = None,
) -> list[RetrievedChunk]:
    """Return the top-K most relevant chunks owned by ``user_id`` in ``document_ids``."""
    if not document_ids or not question.strip():
        return []

    limit = settings.retrieval_top_k if top_k is None else top_k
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
        .order_by(distance_expr.asc())
        .limit(limit)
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
