"""Deterministic retrieval evaluation for MindVault.

Compares vector-only, keyword-only (PostgreSQL FTS), and hybrid RRF retrieval
on a controlled, distractor-heavy corpus in real PostgreSQL + pgvector.

Run from ``backend/``:
    .\\.venv\\Scripts\\python.exe scripts/evaluate_retrieval.py

Always cleans up synthetic users, documents, and chunks in a ``finally`` block.
"""

from __future__ import annotations

import sys
import uuid
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import delete, func, select, text

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.session import SessionLocal
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.models.user import User
from app.services.embedding_service import embed_query, embed_texts
from app.services.retrieval_service import (
    RetrievedChunk,
    retrieve_keyword_chunks,
    retrieve_relevant_chunks,
    retrieve_vector_chunks,
)


@dataclass(frozen=True)
class EvalDoc:
    key: str
    owner: str
    filename: str
    pages: list[tuple[int, str, str]]  # (page_number, chunk_key, content)


@dataclass(frozen=True)
class EvalQuery:
    category: str
    query: str
    selected_doc_keys: list[str]
    expected_chunk_keys: set[str]  # empty => negative / no relevant answer


EVAL_DOCS: list[EvalDoc] = [
    EvalDoc(
        key="ops_runbook",
        owner="alice",
        filename="ops_runbook.pdf",
        pages=[
            # Cluster A: Database pool / connection errors (distractors around MV-ERR-4091)
            (1, "db_err_4091", "Database connection pool exhaustion raises error code MV-ERR-4091 and sheds non-critical batch writes until idle connections recover above 20 percent."),
            (2, "db_err_4092", "Database connection timeout raises error code MV-ERR-4092 when TCP handshakes exceed 3 seconds during failover or network partition events."),
            (3, "db_err_4093", "Database deadlock detection raises error code MV-ERR-4093 after two concurrent transactions hold conflicting row locks for more than 1 second."),
            (4, "db_pool_general", "When database connection pools saturate under traffic spikes, latency rises sharply across API workers and background jobs begin queueing."),
            (5, "db_pgbouncer", "PostgreSQL connection pooling uses PgBouncer in transaction mode. Keep default_pool_size tuned to twice the vCPU count to reduce context switching."),
            # Cluster B: PostgreSQL internals (MVCC, vacuum, WAL, indexes)
            (6, "pg_mvcc", "PostgreSQL MVCC keeps multiple row versions so readers never block writers and writers never block readers under snapshot isolation."),
            (7, "pg_vacuum", "Autovacuum reclaims dead tuples created by frequent updates and deletes so table bloat does not slow down sequential scans."),
            (8, "pg_wal_rpo", "Nightly WAL archiving provides a recovery point objective (RPO) of five minutes and a recovery time objective (RTO) under thirty minutes across zones."),
            (9, "pg_hnsw", "Vector search latency can be improved with HNSW indexes in pgvector. HNSW delivers higher recall than IVFFlat at the cost of higher RAM usage."),
            (10, "pg_gin", "PostgreSQL GIN indexes accelerate full-text search lookups on stored tsvector columns without recomputing document lexemes at query time."),
            # Cluster C: Rate limiting & HTTP status codes
            (11, "api_http_429", "Clients exceeding 120 requests per minute receive HTTP 429 Too Many Requests with a Retry-After header specifying seconds until reset."),
            (12, "api_http_503", "When the database health check fails, the API responds with HTTP 503 Service Unavailable and hides internal stack traces from callers."),
            (13, "api_http_401", "Requests with missing, expired, or invalid bearer tokens receive HTTP 401 Unauthorized and trigger a single silent cookie refresh."),
            (14, "api_rate_general", "API gateway throttling protects downstream services from sudden bursts by enforcing per-user sliding window request quotas."),
            # Cluster D: Redis & Celery reliability
            (15, "redis_noeviction", "Redis eviction policy is set to noeviction for Celery broker queues so pending background tasks are never silently dropped under memory pressure."),
            (16, "redis_lru_cache", "Ephemeral response caches use allkeys-lru eviction so hot API payloads stay in RAM while stale cached entries expire automatically."),
            (17, "celery_acks_late", "Workers enable task_acks_late and worker_prefetch_multiplier=1 so an unacknowledged PDF job is redelivered if a worker crashes mid-flight."),
            (18, "celery_retry", "Transient database or embedding failures retry with exponential backoff, whereas corrupted PDFs immediately mark the document failed."),
        ],
    ),
    EvalDoc(
        key="security_arch",
        owner="alice",
        filename="security_arch.pdf",
        pages=[
            # Cluster E: Auth, JWT & secrets
            (1, "sec_jwt_secret", "Token signing requires JWT_SECRET of at least 32 random bytes loaded from environment variables rather than hardcoded in source files."),
            (2, "sec_jwt_rotate", "Rotating the signing secret invalidates previously issued HS256 access tokens, forcing active clients to exchange refresh cookies for new tokens."),
            (3, "sec_refresh_cookie", "Opaque refresh tokens are stored as SHA-256 hashes in refresh_sessions and sent only inside HttpOnly SameSite=Lax cookies, never in localStorage."),
            (4, "sec_argon2", "User passwords are hashed with Argon2id using memory-hard parameters to resist GPU brute-force attacks."),
            (5, "sec_isolation", "Every document query, preview, deletion, and retrieval statement filters explicitly by authenticated user_id to prevent cross-tenant leaks."),
            # Cluster F: RAG & citations
            (6, "rag_rrf", "Hybrid retrieval merges semantic vector search and lexical full-text search using Reciprocal Rank Fusion (RRF) with constant k equal to 60."),
            (7, "rag_chunking", "Extracted PDF text is split into overlapping passages of roughly 200 tokens with 30 tokens of overlap so sentence boundaries remain intact."),
            (8, "rag_citations", "Every assistant answer attaches verified source citations containing document_id, original_filename, page_number, chunk_id, and exact excerpt text."),
            (9, "rag_mttr", "SLA guarantees 99.9 percent API uptime, while MTTR targets under fifteen minutes for Sev-1 incidents affecting document uploads."),
            (10, "rag_embedding_model", "MindVault generates 384-dimensional normalized embeddings using all-MiniLM-L6-v2 lazily loaded once per worker process."),
        ],
    ),
    EvalDoc(
        key="bob_private",
        owner="bob",
        filename="bob_secret.pdf",
        pages=[
            (1, "bob_err_4091", "Confidential: MV-ERR-4091 also appeared in Bob's private cluster alongside internal token BLUE-FALCON-99."),
        ],
    ),
]

EVAL_QUERIES: list[EvalQuery] = [
    # Exact technical identifiers / error codes with distractors
    EvalQuery("exact_error_code", "What causes MV-ERR-4091?", ["ops_runbook", "security_arch"], {"db_err_4091"}),
    EvalQuery("exact_error_code", "MV-ERR-4092 failover", ["ops_runbook", "security_arch"], {"db_err_4092"}),
    EvalQuery("exact_error_code", "Explain MV-ERR-4093", ["ops_runbook", "security_arch"], {"db_err_4093"}),
    EvalQuery("http_code", "When does the API return HTTP 429?", ["ops_runbook", "security_arch"], {"api_http_429"}),
    EvalQuery("http_code_hyphen", "HTTP-429 rate limit", ["ops_runbook", "security_arch"], {"api_http_429"}),
    EvalQuery("config_flag", "Why is noeviction configured for Redis?", ["ops_runbook", "security_arch"], {"redis_noeviction"}),
    EvalQuery("config_flag", "How should JWT_SECRET be configured?", ["ops_runbook", "security_arch"], {"sec_jwt_secret"}),
    EvalQuery("config_flag", "What does task_acks_late do in Celery?", ["ops_runbook", "security_arch"], {"celery_acks_late"}),
    EvalQuery("model_name", "Which embedding model all-MiniLM-L6-v2 is used?", ["ops_runbook", "security_arch"], {"rag_embedding_model"}),
    # Acronyms
    EvalQuery("acronym", "PostgreSQL MVCC", ["ops_runbook", "security_arch"], {"pg_mvcc"}),
    EvalQuery("acronym", "RPO and RTO targets", ["ops_runbook", "security_arch"], {"pg_wal_rpo"}),
    EvalQuery("acronym", "What is the MTTR for Sev-1 incidents?", ["ops_runbook", "security_arch"], {"rag_mttr"}),
    # Semantic / paraphrased questions (little or no keyword overlap)
    EvalQuery("semantic", "How do we avoid losing background jobs when RAM runs out?", ["ops_runbook", "security_arch"], {"redis_noeviction"}),
    EvalQuery("semantic", "How does Postgres prevent readers from waiting on writers?", ["ops_runbook", "security_arch"], {"pg_mvcc"}),
    EvalQuery("semantic", "Why are login credentials kept out of browser localStorage?", ["ops_runbook", "security_arch"], {"sec_refresh_cookie"}),
    EvalQuery("semantic", "How do we verify generated answers link back to PDF pages?", ["ops_runbook", "security_arch"], {"rag_citations"}),
    # Multi-relevant query
    EvalQuery("multi_relevant", "database connection pool errors and throttling", ["ops_runbook", "security_arch"], {"db_err_4091", "db_pool_general"}),
    # Single-document filter
    EvalQuery("single_doc_filter", "HNSW versus IVFFlat recall", ["ops_runbook"], {"pg_hnsw"}),
    # Negative / unrelated queries (should ideally abstain / return 0!)
    EvalQuery("negative", "quantum entanglement superconducting qubit calibration", ["ops_runbook", "security_arch"], set()),
    EvalQuery("negative", "sourdough bread fermentation temperature schedule", ["ops_runbook", "security_arch"], set()),
    EvalQuery("negative", "best hiking trails in Patagonia during winter", ["ops_runbook", "security_arch"], set()),
    EvalQuery("negative", "how to tune a classic Fender Stratocaster guitar bridge", ["ops_runbook", "security_arch"], set()),
    # User isolation
    EvalQuery("user_isolation", "BLUE-FALCON-99 MV-ERR-4091", ["ops_runbook", "security_arch", "bob_private"], {"db_err_4091"}),
]


def _recall_at_k(results: list[RetrievedChunk], expected_ids: set[uuid.UUID], k: int) -> float:
    if not expected_ids:
        return 0.0
    top_ids = {r.chunk_id for r in results[:k]}
    return len(top_ids & expected_ids) / len(expected_ids)


def _precision_at_k(results: list[RetrievedChunk], expected_ids: set[uuid.UUID], k: int) -> float:
    top_k_res = results[:k]
    if not top_k_res:
        return 0.0
    hits = sum(1 for r in top_k_res if r.chunk_id in expected_ids)
    return hits / len(top_k_res)


def _first_rank(results: list[RetrievedChunk], expected_ids: set[uuid.UUID]) -> int | None:
    for idx, r in enumerate(results, start=1):
        if r.chunk_id in expected_ids:
            return idx
    return None


def _print_summary(label: str, rows: list[tuple[EvalQuery, list[RetrievedChunk], set[uuid.UUID]]]) -> None:
    pos = [(q, res, exp) for q, res, exp in rows if exp]
    neg = [(q, res, exp) for q, res, exp in rows if not exp]
    n = len(pos)
    r1 = sum(_recall_at_k(res, exp, 1) for _, res, exp in pos) / n
    r3 = sum(_recall_at_k(res, exp, 3) for _, res, exp in pos) / n
    r5 = sum(_recall_at_k(res, exp, 5) for _, res, exp in pos) / n
    p3 = sum(_precision_at_k(res, exp, 3) for _, res, exp in pos) / n
    mrr = sum(
        (1.0 / rank) if (rank := _first_rank(res, exp)) is not None else 0.0
        for _, res, exp in pos
    ) / n
    neg_abstain = sum(1 for _, res, _ in neg if len(res) == 0)
    print(
        f"{label:<14} | R@1={r1:.3f} | R@3={r3:.3f} | R@5={r5:.3f} | "
        f"P@3={p3:.3f} | MRR={mrr:.3f} | NegAbstain={neg_abstain}/{len(neg)}"
    )


def main() -> None:
    top_k = 5
    db = SessionLocal()
    created_user_ids: list[uuid.UUID] = []
    try:
        alice = User(email=f"eval_alice_{uuid.uuid4().hex[:8]}@example.com", password_hash="x")
        bob = User(email=f"eval_bob_{uuid.uuid4().hex[:8]}@example.com", password_hash="x")
        db.add_all([alice, bob])
        db.flush()
        created_user_ids.extend([alice.id, bob.id])
        owners = {"alice": alice, "bob": bob}

        doc_ids_by_key: dict[str, uuid.UUID] = {}
        chunk_ids_by_key: dict[str, uuid.UUID] = {}
        chunk_key_by_id: dict[uuid.UUID, str] = {}

        all_texts: list[str] = []
        chunk_specs: list[tuple[uuid.UUID, int, int, str, str]] = []
        for edoc in EVAL_DOCS:
            owner = owners[edoc.owner]
            doc = Document(
                user_id=owner.id,
                original_filename=edoc.filename,
                storage_key=f"eval/{uuid.uuid4().hex}.pdf",
                mime_type="application/pdf",
                file_size=1024,
                status=DocumentStatus.COMPLETED,
            )
            db.add(doc)
            db.flush()
            doc_ids_by_key[edoc.key] = doc.id
            for idx, (page_num, chunk_key, content) in enumerate(edoc.pages):
                all_texts.append(content)
                chunk_specs.append((doc.id, idx, page_num, chunk_key, content))

        embeddings = embed_texts(all_texts)
        for (doc_id, chunk_index, page_num, chunk_key, content), emb in zip(
            chunk_specs, embeddings, strict=True
        ):
            chunk = DocumentChunk(
                document_id=doc_id,
                chunk_index=chunk_index,
                page_number=page_num,
                token_count=len(content.split()),
                content=content,
                embedding=emb,
            )
            db.add(chunk)
            db.flush()
            chunk_ids_by_key[chunk_key] = chunk.id
            chunk_key_by_id[chunk.id] = chunk_key

        db.commit()

        populated = db.execute(
            select(func.count())
            .select_from(DocumentChunk)
            .where(
                DocumentChunk.id.in_(list(chunk_key_by_id.keys())),
                DocumentChunk.search_vector.is_not(None),
            )
        ).scalar()
        print(f"Corpus: {len(chunk_key_by_id)} chunks (search_vector={populated}/{len(chunk_key_by_id)})")
        print(f"Queries: {len(EVAL_QUERIES)} (top_k={top_k})\n")

        vec_rows: list[tuple[EvalQuery, list[RetrievedChunk], set[uuid.UUID]]] = []
        kw_rows: list[tuple[EvalQuery, list[RetrievedChunk], set[uuid.UUID]]] = []
        hyb_rows: list[tuple[EvalQuery, list[RetrievedChunk], set[uuid.UUID]]] = []
        bob_leak = False

        print(f"{'Category':<18} {'VecRk':<6} {'KwRk':<6} {'HybRk':<6} {'BestDist':<9} {'HybN':<5} Query")
        print("-" * 105)
        for q in EVAL_QUERIES:
            doc_ids = [doc_ids_by_key[k] for k in q.selected_doc_keys]
            expected_ids = {chunk_ids_by_key[k] for k in q.expected_chunk_keys}

            vec_res = retrieve_vector_chunks(db, alice.id, doc_ids, q.query, top_k=top_k)
            kw_res = retrieve_keyword_chunks(db, alice.id, doc_ids, q.query, top_k=top_k)
            hyb_res = retrieve_relevant_chunks(db, alice.id, doc_ids, q.query, top_k=top_k)

            for r in (*vec_res, *kw_res, *hyb_res):
                if chunk_key_by_id[r.chunk_id] == "bob_err_4091":
                    bob_leak = True

            vec_rows.append((q, vec_res, expected_ids))
            kw_rows.append((q, kw_res, expected_ids))
            hyb_rows.append((q, hyb_res, expected_ids))

            best_dist = min((r.distance for r in vec_res if r.distance is not None), default=None)
            dist_str = f"{best_dist:.3f}" if best_dist is not None else "-"
            vr = str(_first_rank(vec_res, expected_ids) or "-") if expected_ids else "neg"
            kr = str(_first_rank(kw_res, expected_ids) or "-") if expected_ids else "neg"
            hr = str(_first_rank(hyb_res, expected_ids) or "-") if expected_ids else "neg"
            print(f"{q.category:<18} {vr:<6} {kr:<6} {hr:<6} {dist_str:<9} {len(hyb_res):<5} {q.query}")

        print("\n--- Aggregate Metrics ---")
        _print_summary("Vector-only", vec_rows)
        _print_summary("Keyword-only", kw_rows)
        _print_summary("Hybrid RRF", hyb_rows)
        print(f"User isolation leaked Bob's private chunk: {bob_leak}")

        # Distance distribution for relevant vs negative queries (to calibrate filtering)
        pos_dists = [
            r.distance
            for q, res, exp in vec_rows
            if exp
            for r in res[:1]
            if r.chunk_id in exp and r.distance is not None
        ]
        neg_dists = [
            r.distance
            for q, res, exp in vec_rows
            if not exp
            for r in res[:1]
            if r.distance is not None
        ]
        print("\n--- Top-1 Vector Cosine Distance Distribution ---")
        print(f"Relevant top-1  (n={len(pos_dists)}): min={min(pos_dists):.3f}, max={max(pos_dists):.3f}, vals={[round(x, 3) for x in sorted(pos_dists)]}")
        print(f"Negative top-1  (n={len(neg_dists)}): min={min(neg_dists):.3f}, max={max(neg_dists):.3f}, vals={[round(x, 3) for x in sorted(neg_dists)]}")

    finally:
        if created_user_ids:
            db.execute(delete(User).where(User.id.in_(created_user_ids)))
            db.commit()
        db.close()
        print("\nCleanup complete: synthetic users/documents/chunks deleted.")


if __name__ == "__main__":
    main()
