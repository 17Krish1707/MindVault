"""Hybrid document retrieval backed by pgvector, PostgreSQL FTS, identifier matching, and RRF."""

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import Integer, case, cast, func, literal, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.services.embedding_service import embed_query

# Common uppercase words/acronyms that are too generic to treat as exact technical identifiers.
_IDENTIFIER_STOPWORDS = frozenset({
    "A", "I", "AM", "AN", "AS", "AT", "BE", "BY", "DO", "GO", "IF", "IN", "IS",
    "IT", "ME", "MY", "NO", "OF", "ON", "OR", "SO", "TO", "UP", "US", "WE",
    "AND", "ARE", "BUT", "CAN", "FOR", "GET", "HAS", "HOW", "NOT", "NOW", "OFF",
    "ONE", "OUT", "OWN", "SET", "THE", "TOO", "USE", "WAS", "WHO", "WHY", "YES",
    "API", "PDF", "URL", "HTTP", "HTTPS",
})

_MAX_IDENTIFIERS = 6

# Matches:
# - Punctuation-joined identifiers (MV-ERR-4091, JWT_SECRET, task_acks_late, all-MiniLM-L6-v2, Sev-1, HTTP-429)
# - HTTP status code pairs (HTTP 429)
# - Uppercase acronyms with 2+ letters (MVCC, RPO, RTO, MTTR, HNSW, WAL)
# - Standalone 3-to-5 digit codes (429, 4091)
_IDENTIFIER_PATTERN = re.compile(
    r"""
    (?<![A-Za-z0-9_-])
    (?:
        [A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+   # hyphen/underscore identifiers
        | [A-Z]{2,}(?:[0-9]+[A-Z0-9]*)?     # uppercase acronyms (MVCC, RPO, RTO, etc.)
        | [0-9]{3,5}                        # numeric status/error codes (429, 4091)
    )
    (?![A-Za-z0-9_-])
    """,
    re.VERBOSE,
)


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
    identifier_score: float | None = None
    rrf_score: float = 0.0
    vector_rank: int | None = None
    keyword_rank: int | None = None
    identifier_rank: int | None = None


def extract_technical_identifiers(question: str) -> list[str]:
    """Extract high-signal technical identifiers from a natural-language question.

    Returns deduplicated identifiers in appearance order, capped at ``_MAX_IDENTIFIERS``.
    """
    seen: set[str] = set()
    identifiers: list[str] = []

    for match in _IDENTIFIER_PATTERN.finditer(question):
        token = match.group(0)
        upper = token.upper()
        if upper in _IDENTIFIER_STOPWORDS or upper in seen:
            continue
        seen.add(upper)
        identifiers.append(token)
        if len(identifiers) >= _MAX_IDENTIFIERS:
            break

    return identifiers


def _identifier_to_regex(identifier: str) -> str:
    """Convert an identifier into a case-insensitive PostgreSQL word-boundary regex.

    Allows ``-``, ``_``, or a single space to interchange inside punctuated codes so
    e.g. ``HTTP-429`` matches ``HTTP 429`` while ``429`` will not match ``14290``.
    """
    parts = re.split(r"[-_]", identifier)
    escaped_parts = [re.escape(part) for part in parts if part]
    body = r"[-_\s]".join(escaped_parts) if len(escaped_parts) > 1 else re.escape(identifier)
    return rf"\y{body}\y"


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


def _retrieve_identifier_candidates(
    db: Session,
    user_id: uuid.UUID,
    document_ids: list[uuid.UUID],
    identifiers: list[str],
    candidate_limit: int,
) -> list[RetrievedChunk]:
    """Fetch candidates matching extracted technical identifiers within owned selected docs.

    Scoped strictly by ``user_id``, ``document_ids``, and ``status = completed`` so
    PostgreSQL filters via B-tree indexes before checking word-boundary regexes.
    """
    if not identifiers:
        return []

    patterns = [_identifier_to_regex(ident) for ident in identifiers]
    match_clauses = [DocumentChunk.content.op("~*")(pat) for pat in patterns]

    score_terms = [
        case((DocumentChunk.content.op("~*")(pat), literal(1)), else_=literal(0))
        for pat in patterns
    ]
    id_score_expr = cast(sum(score_terms), Integer).label("identifier_score")

    stmt = (
        select(
            DocumentChunk.id,
            DocumentChunk.document_id,
            Document.original_filename,
            DocumentChunk.page_number,
            DocumentChunk.content,
            id_score_expr,
        )
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(
            Document.user_id == user_id,
            Document.id.in_(document_ids),
            Document.status == DocumentStatus.COMPLETED,
            or_(*match_clauses),
        )
        .order_by(id_score_expr.desc(), DocumentChunk.id.asc())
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
            identifier_score=float(row.identifier_score),
        )
        for row in rows
    ]


def _new_fusion_entry(chunk: RetrievedChunk) -> dict[str, object]:
    return {
        "chunk_id": chunk.chunk_id,
        "document_id": chunk.document_id,
        "original_filename": chunk.original_filename,
        "page_number": chunk.page_number,
        "content": chunk.content,
        "distance": None,
        "keyword_score": None,
        "identifier_score": None,
        "rrf_score": 0.0,
        "vector_rank": None,
        "keyword_rank": None,
        "identifier_rank": None,
    }


def reciprocal_rank_fusion(
    vector_candidates: list[RetrievedChunk],
    keyword_candidates: list[RetrievedChunk],
    identifier_candidates: list[RetrievedChunk] | None = None,
    *,
    rrf_k: int | None = None,
    top_k: int | None = None,
) -> list[RetrievedChunk]:
    """Merge ranked candidate lists using Reciprocal Rank Fusion (RRF).

    Formula: score(d) = sum(1 / (k + rank_i(d))) across every list where ``d`` appears.
    Ranks are 1-indexed.
    """
    id_candidates = identifier_candidates or []
    if not vector_candidates and not keyword_candidates and not id_candidates:
        return []

    k = settings.rrf_k if rrf_k is None else rrf_k
    limit = settings.retrieval_top_k if top_k is None else top_k

    fused: dict[uuid.UUID, dict[str, object]] = {}

    for rank, chunk in enumerate(vector_candidates, start=1):
        entry = fused.setdefault(chunk.chunk_id, _new_fusion_entry(chunk))
        entry["distance"] = chunk.distance
        entry["vector_rank"] = rank
        entry["rrf_score"] = float(entry["rrf_score"]) + (1.0 / (k + rank))

    for rank, chunk in enumerate(keyword_candidates, start=1):
        entry = fused.setdefault(chunk.chunk_id, _new_fusion_entry(chunk))
        entry["keyword_score"] = chunk.keyword_score
        entry["keyword_rank"] = rank
        entry["rrf_score"] = float(entry["rrf_score"]) + (1.0 / (k + rank))

    for rank, chunk in enumerate(id_candidates, start=1):
        entry = fused.setdefault(chunk.chunk_id, _new_fusion_entry(chunk))
        entry["identifier_score"] = chunk.identifier_score
        entry["identifier_rank"] = rank
        entry["rrf_score"] = float(entry["rrf_score"]) + (1.0 / (k + rank))

    def _sort_key(item: dict[str, object]) -> tuple[float, int, int, int, int, str]:
        v_rank = item["vector_rank"] if item["vector_rank"] is not None else 10**9
        k_rank = item["keyword_rank"] if item["keyword_rank"] is not None else 10**9
        i_rank = item["identifier_rank"] if item["identifier_rank"] is not None else 10**9
        best_rank = min(int(v_rank), int(k_rank), int(i_rank))
        return (
            -float(item["rrf_score"]),
            best_rank,
            int(v_rank),
            int(k_rank),
            int(i_rank),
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
            identifier_score=item["identifier_score"],  # type: ignore[arg-type]
            rrf_score=float(item["rrf_score"]),
            vector_rank=item["vector_rank"],  # type: ignore[arg-type]
            keyword_rank=item["keyword_rank"],  # type: ignore[arg-type]
            identifier_rank=item["identifier_rank"],  # type: ignore[arg-type]
        )
        for item in ranked_items
    ]


def filter_relevant_chunks(
    chunks: list[RetrievedChunk],
    *,
    max_vector_distance: float | None = None,
) -> list[RetrievedChunk]:
    """Conservatively remove irrelevant chunks using individual retrieval signals.

    A chunk is kept if it matched PostgreSQL full-text search, matched an extracted
    technical identifier, OR has vector cosine distance ``<= max_vector_distance``.
    RRF scores are intentionally NOT treated as calibrated probabilities.
    """
    threshold = (
        settings.retrieval_max_vector_distance
        if max_vector_distance is None
        else max_vector_distance
    )
    kept: list[RetrievedChunk] = []
    for chunk in chunks:
        if chunk.keyword_rank is not None or chunk.identifier_rank is not None:
            kept.append(chunk)
        elif chunk.distance is not None and chunk.distance <= threshold:
            kept.append(chunk)
    return kept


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
    apply_relevance_filter: bool | None = None,
    max_vector_distance: float | None = None,
) -> list[RetrievedChunk]:
    """Return top-K relevant chunks via hybrid search (vector + FTS + identifiers + RRF)."""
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
    identifiers = extract_technical_identifiers(clean_question)
    identifier_candidates = _retrieve_identifier_candidates(
        db, user_id, document_ids, identifiers, candidate_limit
    )

    # Fuse all candidates before filtering so lexical/identifier matches keep their vector distance
    # when present, and limit to top_k after filtering irrelevant tails.
    fused = reciprocal_rank_fusion(
        vector_candidates,
        keyword_candidates,
        identifier_candidates,
        rrf_k=rrf_k,
        top_k=max(candidate_limit, limit),
    )

    should_filter = (
        settings.retrieval_enable_relevance_filter
        if apply_relevance_filter is None
        else apply_relevance_filter
    )
    if should_filter:
        fused = filter_relevant_chunks(fused, max_vector_distance=max_vector_distance)

    return fused[:limit]
