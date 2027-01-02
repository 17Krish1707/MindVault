"""Deterministic evaluation comparing vector-only vs hybrid (pgvector + FTS + RRF) retrieval.

Run from ``backend/``:
    .\\.venv\\Scripts\\python.exe scripts/evaluate_retrieval.py

Creates temporary synthetic users/documents in PostgreSQL, computes Recall@K and MRR,
verifies multi-document filtering and user isolation, inspects query plans, and
always deletes all synthetic rows in a ``finally`` block.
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
    retrieve_relevant_chunks,
    retrieve_vector_chunks,
)


@dataclass(frozen=True)
class EvalDoc:
    key: str
    owner: str  # "alice" or "bob"
    filename: str
    pages: list[tuple[int, str, str]]  # (page_number, chunk_key, content)


@dataclass(frozen=True)
class EvalQuery:
    category: str
    query: str
    selected_doc_keys: list[str]
    expected_chunk_keys: set[str]  # empty means negative / no relevant result
    owner: str = "alice"


EVAL_DOCS: list[EvalDoc] = [
    EvalDoc(
        key="ops_runbook",
        owner="alice",
        filename="ops_runbook.pdf",
        pages=[
            (1, "ops_err_4091", "Database pool exhaustion triggers error code MV-ERR-4091 and sheds non-critical batch writes until idle connections recover above twenty percent."),
            (2, "ops_pg_tuning", "PostgreSQL connection pooling uses PgBouncer in transaction mode. Keep default_pool_size tuned to twice the vCPU count to reduce context switching."),
            (3, "ops_redis_evict", "Redis eviction policy is set to noeviction for Celery broker queues so pending background tasks are never silently dropped under memory pressure."),
            (4, "ops_hnsw_vs_ivf", "Vector search latency can be improved with HNSW indexes in pgvector. HNSW delivers higher recall than IVFFlat at the cost of higher RAM consumption and slower index builds."),
            (5, "ops_backup_rpo", "Nightly WAL archiving provides a recovery point objective (RPO) of five minutes and a recovery time objective (RTO) under thirty minutes across availability zones."),
            (6, "ops_health_probe", "Kubernetes readiness probes hit GET /health/db every ten seconds and remove unhealthy pods from the service load balancer after three consecutive failures."),
        ],
    ),
    EvalDoc(
        key="arch_guide",
        owner="alice",
        filename="arch_guide.pdf",
        pages=[
            (1, "arch_rrf", "Hybrid retrieval merges semantic vector search and lexical full-text search using Reciprocal Rank Fusion (RRF) with constant k equal to 60."),
            (2, "arch_auth_jwt", "User sessions rely on short-lived HS256 JWT access tokens stored in memory paired with rotating opaque refresh tokens in HttpOnly cookies."),
            (3, "arch_chunking", "Extracted PDF text is split into overlapping passages of roughly 200 tokens with 30 tokens of overlap so sentence boundaries remain intact."),
            (4, "arch_citations", "Every assistant answer attaches verified source citations containing document_id, original_filename, page_number, chunk_id, and the exact excerpt text."),
            (5, "arch_similar_pool", "Frontend worker pools throttle concurrent PDF page renders to keep scrolling smooth on low-memory laptop browsers."),
            (6, "arch_acronyms", "SLA guarantees 99.9 percent API uptime, while MTTR targets under fifteen minutes for Sev-1 incidents affecting document uploads."),
        ],
    ),
    EvalDoc(
        key="bob_private",
        owner="bob",
        filename="bob_secret.pdf",
        pages=[
            (1, "bob_err_4091", "Private note: error code MV-ERR-4091 is also mentioned inside Bob's confidential security report with secret token BLUE-FALCON-99."),
        ],
    ),
]

EVAL_QUERIES: list[EvalQuery] = [
    EvalQuery(
        category="exact_keyword",
        query="MV-ERR-4091",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"ops_err_4091"},
    ),
    EvalQuery(
        category="exact_keyword",
        query="noeviction Celery broker",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"ops_redis_evict"},
    ),
    EvalQuery(
        category="acronym",
        query="RPO and RTO backup targets",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"ops_backup_rpo"},
    ),
    EvalQuery(
        category="acronym",
        query="MTTR Sev-1",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"arch_acronyms"},
    ),
    EvalQuery(
        category="semantic_paraphrase",
        query="How do we avoid losing background jobs when RAM runs out?",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"ops_redis_evict"},
    ),
    EvalQuery(
        category="semantic_paraphrase",
        query="Why are tokens rotated and kept out of localStorage?",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"arch_auth_jwt"},
    ),
    EvalQuery(
        category="similar_terminology",
        query="PgBouncer database connection pool size",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"ops_pg_tuning"},
    ),
    EvalQuery(
        category="multi_doc_cross",
        query="How does the system verify answers trace back to PDF pages?",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys={"arch_citations"},
    ),
    EvalQuery(
        category="single_doc_filter",
        query="HNSW recall versus IVFFlat",
        selected_doc_keys=["ops_runbook"],
        expected_chunk_keys={"ops_hnsw_vs_ivf"},
    ),
    EvalQuery(
        category="negative_no_match",
        query="quantum entanglement superconducting qubit calibration",
        selected_doc_keys=["ops_runbook", "arch_guide"],
        expected_chunk_keys=set(),
    ),
    EvalQuery(
        category="user_isolation",
        query="BLUE-FALCON-99 MV-ERR-4091",
        selected_doc_keys=["ops_runbook", "arch_guide", "bob_private"],
        expected_chunk_keys={"ops_err_4091"},
    ),
]


def _first_relevant_rank(results: list[RetrievedChunk], expected_ids: set[uuid.UUID]) -> int | None:
    for idx, r in enumerate(results, start=1):
        if r.chunk_id in expected_ids:
            return idx
    return None


def main() -> None:
    top_k = 3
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

        # Verify generated search_vector populated automatically.
        populated = db.execute(
            select(func.count())
            .select_from(DocumentChunk)
            .where(
                DocumentChunk.id.in_(list(chunk_key_by_id.keys())),
                DocumentChunk.search_vector.is_not(None),
            )
        ).scalar()
        print(f"Populated search_vector rows: {populated}/{len(chunk_key_by_id)}")
        print(f"Evaluating {len(EVAL_QUERIES)} queries at K={top_k} (RRF k=60)\n")

        vec_hits = 0
        hyb_hits = 0
        vec_rr_sum = 0.0
        hyb_rr_sum = 0.0
        positive_count = 0
        bob_leak_detected = False

        print(f"{'Category':<22} {'Vec@1':<6} {'Hyb@1':<6} {'VecRank':<8} {'HybRank':<8} Query")
        print("-" * 98)
        for q in EVAL_QUERIES:
            doc_ids = [doc_ids_by_key[k] for k in q.selected_doc_keys]
            expected_ids = {chunk_ids_by_key[k] for k in q.expected_chunk_keys}

            vec_res = retrieve_vector_chunks(db, alice.id, doc_ids, q.query, top_k=top_k)
            hyb_res = retrieve_relevant_chunks(db, alice.id, doc_ids, q.query, top_k=top_k)

            # User isolation check.
            for r in (*vec_res, *hyb_res):
                if chunk_key_by_id[r.chunk_id] == "bob_err_4091":
                    bob_leak_detected = True

            if not q.expected_chunk_keys:
                print(
                    f"{q.category:<22} {'n/a':<6} {'n/a':<6} {'neg':<8} {'neg':<8} "
                    f"{q.query} (vec={len(vec_res)}, hyb={len(hyb_res)})"
                )
                continue

            positive_count += 1
            v_rank = _first_relevant_rank(vec_res, expected_ids)
            h_rank = _first_relevant_rank(hyb_res, expected_ids)

            if v_rank is not None:
                vec_hits += 1
                vec_rr_sum += 1.0 / v_rank
            if h_rank is not None:
                hyb_hits += 1
                hyb_rr_sum += 1.0 / h_rank

            v_top1 = "YES" if v_rank == 1 else "NO"
            h_top1 = "YES" if h_rank == 1 else "NO"
            print(
                f"{q.category:<22} {v_top1:<6} {h_top1:<6} "
                f"{str(v_rank or '-'):<8} {str(h_rank or '-'):<8} {q.query}"
            )

        print("\n--- Summary Metrics (Positive Queries Only) ---")
        print(f"Positive queries: {positive_count}")
        print(f"Vector-only Recall@{top_k}: {vec_hits / positive_count:.3f} ({vec_hits}/{positive_count})")
        print(f"Hybrid RRF  Recall@{top_k}: {hyb_hits / positive_count:.3f} ({hyb_hits}/{positive_count})")
        print(f"Vector-only MRR:       {vec_rr_sum / positive_count:.3f}")
        print(f"Hybrid RRF  MRR:       {hyb_rr_sum / positive_count:.3f}")
        print(f"User isolation leaked Bob's private chunk: {bob_leak_detected}")

        # Inspect EXPLAIN plans for keyword FTS and vector queries.
        print("\n--- EXPLAIN (FTS Query) ---")
        fts_plan = db.execute(
            text("""
                EXPLAIN
                SELECT dc.id, ts_rank_cd(dc.search_vector, websearch_to_tsquery('english', :q)) AS score
                FROM document_chunks dc
                JOIN documents d ON dc.document_id = d.id
                WHERE d.user_id = :uid
                  AND d.status = 'completed'
                  AND dc.search_vector @@ websearch_to_tsquery('english', :q)
                ORDER BY score DESC
                LIMIT 20
            """),
            {"q": "MV-ERR-4091", "uid": str(alice.id)},
        ).scalars().all()
        for line in fts_plan:
            print(" ", line)

        print("\n--- EXPLAIN (Vector Query) ---")
        qv = embed_query("MV-ERR-4091")
        vec_plan = db.execute(
            text("""
                EXPLAIN
                SELECT dc.id, dc.embedding <=> CAST(:qv AS vector) AS distance
                FROM document_chunks dc
                JOIN documents d ON dc.document_id = d.id
                WHERE d.user_id = :uid
                  AND d.status = 'completed'
                  AND dc.embedding IS NOT NULL
                ORDER BY distance ASC
                LIMIT 20
            """),
            {"qv": str(qv), "uid": str(alice.id)},
        ).scalars().all()
        for line in vec_plan:
            print(" ", line)

    finally:
        if created_user_ids:
            db.execute(delete(User).where(User.id.in_(created_user_ids)))
            db.commit()
        db.close()
        print("\nCleanup complete: synthetic users/documents/chunks deleted.")


if __name__ == "__main__":
    main()
