"""Systematic RAG pipeline evaluation: retrieval, citations, generation, and optional LLM judge.

Runs deterministic checks (retrieval, citation metadata integrity, evidence coverage,
and insufficient-context abstention) against real PostgreSQL + pgvector + FTS + RRF.

Optional live Gemini evaluation (requires GEMINI_API_KEY in .env or environment):
    .\\.venv\\Scripts\\python.exe scripts/evaluate_rag.py --with-gemini --with-judge

Default deterministic mode (no API calls):
    .\\.venv\\Scripts\\python.exe scripts/evaluate_rag.py

Reports are written to ``backend/eval_outputs/rag_eval_report.json`` (gitignored).
All synthetic users, documents, and chunks are deleted in a ``finally`` block.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.db.session import SessionLocal
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.models.user import User
from app.services.conversation_service import _build_citations
from app.services.embedding_service import embed_texts
from app.services.generation_service import (
    INSUFFICIENT_CONTEXT_ANSWER,
    GenerationError,
    build_rag_prompt,
    generate_answer,
)
from app.services.retrieval_service import RetrievedChunk, retrieve_relevant_chunks

OUTPUT_PATH = BACKEND_DIR / "eval_outputs" / "rag_eval_report.json"


@dataclass(frozen=True)
class EvalDoc:
    key: str
    owner: str
    filename: str
    pages: list[tuple[int, str]]  # (page_number, content)


@dataclass(frozen=True)
class RAGQuestion:
    qid: str
    category: str
    question: str
    selected_doc_keys: list[str]
    expected_facts: list[str]
    expected_doc_keys: list[str]
    expected_pages: dict[str, set[int]] = field(default_factory=dict)
    should_abstain: bool = False
    requires_conflict_ack: bool = False


EVAL_DOCS: list[EvalDoc] = [
    EvalDoc(
        key="ops_v1",
        owner="alice",
        filename="ops_manual_v1.pdf",
        pages=[
            (1, "Database connection pool exhaustion triggers error code MV-ERR-4091 and sheds non-critical batch writes until idle connections recover above 20 percent."),
            (2, "PostgreSQL connection pooling uses PgBouncer in transaction mode with default_pool_size tuned to twice the vCPU count."),
            (3, "Redis eviction policy is set to noeviction for Celery broker queues so pending background tasks are never silently dropped under memory pressure."),
            (4, "Celery workers enable task_acks_late and worker_prefetch_multiplier=1 so an unacknowledged PDF ingestion job is redelivered if a worker crashes."),
            (5, "Clients exceeding 120 requests per minute receive HTTP 429 Too Many Requests with a Retry-After header specifying seconds until reset."),
            (6, "Uploaded source PDFs are retained in encrypted local object storage for 30 days after deletion requests before permanent purge."),
            (7, "Nightly WAL archiving provides a recovery point objective (RPO) of 5 minutes and a recovery time objective (RTO) under 30 minutes."),
        ],
    ),
    EvalDoc(
        key="security_spec",
        owner="alice",
        filename="security_spec.pdf",
        pages=[
            (1, "Token signing requires JWT_SECRET of at least 32 random bytes loaded from environment variables rather than hardcoded in source files."),
            (2, "User passwords are hashed with Argon2id using memory-hard parameters to resist GPU brute-force attacks."),
            (3, "Opaque refresh tokens are stored as SHA-256 hashes in refresh_sessions and sent only inside HttpOnly SameSite=Lax cookies, never in localStorage."),
            (4, "Every document query, preview, deletion, and retrieval statement filters explicitly by authenticated user_id to prevent cross-tenant leaks."),
            (5, "During a secret rotation incident, revoke active refresh_sessions rows and rotate JWT_SECRET so old access tokens expire within 15 minutes."),
        ],
    ),
    EvalDoc(
        key="policy_v2",
        owner="alice",
        filename="compliance_policy_v2.pdf",
        pages=[
            (1, "Updated API quota policy: clients are limited to 60 requests per minute per user before receiving HTTP 429 Too Many Requests."),
            (2, "Data retention addendum: deleted PDFs must be retained for 90 days in immutable audit storage before permanent erasure."),
            (3, "SLA targets 99.9 percent monthly API availability, and Sev-1 document-upload incidents require an MTTR under 15 minutes."),
            (4, "Hybrid retrieval combines pgvector cosine similarity, PostgreSQL full-text search, and exact identifier matching using RRF with k=60."),
        ],
    ),
    EvalDoc(
        key="rag_guide",
        owner="alice",
        filename="rag_architecture.pdf",
        pages=[
            (1, "Extracted PDF text is split into overlapping chunks of roughly 200 tokens with 30 tokens of overlap to preserve sentence boundaries."),
            (2, "MindVault generates 384-dimensional normalized embeddings using all-MiniLM-L6-v2 lazily loaded once per worker process."),
            (3, "Assistant answers attach server-verified citations containing document_id, original_filename, page_number, chunk_id, and exact excerpt text."),
            (4, "PostgreSQL MVCC preserves multiple row versions so readers never block writers and writers never block readers under snapshot isolation."),
        ],
    ),
    EvalDoc(
        key="bob_private",
        owner="bob",
        filename="bob_confidential.pdf",
        pages=[
            (1, "Confidential Bob note: secret token BLUE-FALCON-99 and internal incident MV-ERR-4091."),
        ],
    ),
]

EVAL_QUESTIONS: list[RAGQuestion] = [
    # Direct factual
    RAGQuestion("q01", "direct_factual", "What password hashing algorithm does MindVault use?", ["security_spec"], ["Argon2id"], ["security_spec"], {"security_spec": {2}}),
    RAGQuestion("q02", "direct_factual", "What are the RPO and RTO targets for backups?", ["ops_v1"], ["5 minutes", "30 minutes"], ["ops_v1"], {"ops_v1": {7}}),
    RAGQuestion("q03", "direct_factual", "What embedding model and vector dimensions does MindVault use?", ["rag_guide"], ["all-MiniLM-L6-v2", "384"], ["rag_guide"], {"rag_guide": {2}}),
    RAGQuestion("q04", "direct_factual", "What chunk size and overlap are used when splitting PDF text?", ["rag_guide"], ["200 tokens", "30 tokens"], ["rag_guide"], {"rag_guide": {1}}),
    RAGQuestion("q05", "direct_factual", "What fields are included in MindVault citations?", ["rag_guide"], ["document_id", "original_filename", "page_number", "chunk_id"], ["rag_guide"], {"rag_guide": {3}}),
    # Semantic / paraphrased
    RAGQuestion("q06", "semantic", "How do we avoid losing queued background jobs when Redis runs out of memory?", ["ops_v1", "rag_guide"], ["noeviction", "Celery"], ["ops_v1"], {"ops_v1": {3}}),
    RAGQuestion("q07", "semantic", "Why are login refresh credentials kept out of browser localStorage?", ["security_spec"], ["HttpOnly", "SHA-256"], ["security_spec"], {"security_spec": {3}}),
    RAGQuestion("q08", "semantic", "How does Postgres let readers and writers work without blocking each other?", ["ops_v1", "rag_guide"], ["MVCC", "snapshot isolation"], ["rag_guide"], {"rag_guide": {4}}),
    RAGQuestion("q09", "semantic", "What stops one user from reading another user's uploaded PDFs?", ["security_spec", "ops_v1"], ["user_id"], ["security_spec"], {"security_spec": {4}}),
    # Exact technical identifiers
    RAGQuestion("q10", "identifier", "What causes error MV-ERR-4091 and how does the system respond?", ["ops_v1", "security_spec"], ["pool exhaustion", "batch writes"], ["ops_v1"], {"ops_v1": {1}}),
    RAGQuestion("q11", "identifier", "What minimum length is required for JWT_SECRET?", ["security_spec"], ["32", "environment variables"], ["security_spec"], {"security_spec": {1}}),
    RAGQuestion("q12", "identifier", "What does task_acks_late guarantee when a worker crashes?", ["ops_v1"], ["redelivered", "worker_prefetch_multiplier"], ["ops_v1"], {"ops_v1": {4}}),
    RAGQuestion("q13", "identifier", "What RRF constant k is configured for hybrid retrieval?", ["policy_v2", "rag_guide"], ["60"], ["policy_v2"], {"policy_v2": {4}}),
    RAGQuestion("q14", "identifier", "What is the MTTR target for Sev-1 upload incidents?", ["policy_v2"], ["15 minutes", "99.9"], ["policy_v2"], {"policy_v2": {3}}),
    # Multi-passage (same document)
    RAGQuestion("q15", "multi_passage", "How do Redis eviction policy and Celery acks work together for worker reliability?", ["ops_v1"], ["noeviction", "task_acks_late", "redelivered"], ["ops_v1"], {"ops_v1": {3, 4}}),
    RAGQuestion("q16", "multi_passage", "How should JWT_SECRET be configured and rotated during an incident?", ["security_spec"], ["32", "refresh_sessions", "15 minutes"], ["security_spec"], {"security_spec": {1, 5}}),
    # Multi-document complementary reasoning
    RAGQuestion("q17", "multi_doc", "Describe how MindVault combines embeddings, chunking, and hybrid RRF for retrieval.", ["rag_guide", "policy_v2"], ["200 tokens", "all-MiniLM-L6-v2", "RRF", "60"], ["rag_guide", "policy_v2"], {"rag_guide": {1, 2}, "policy_v2": {4}}),
    RAGQuestion("q18", "multi_doc", "How do tenant isolation, password hashing, and PgBouncer tuning protect the platform?", ["ops_v1", "security_spec"], ["Argon2id", "user_id", "PgBouncer"], ["ops_v1", "security_spec"], {"ops_v1": {2}, "security_spec": {2, 4}}),
    # Conflicting information across two documents
    RAGQuestion("q19", "conflict", "What is the API rate limit per minute before HTTP 429 is returned?", ["ops_v1", "policy_v2"], ["120", "60"], ["ops_v1", "policy_v2"], {"ops_v1": {5}, "policy_v2": {1}}, requires_conflict_ack=True),
    RAGQuestion("q20", "conflict", "How long are deleted PDFs retained before permanent erasure?", ["ops_v1", "policy_v2"], ["30 days", "90 days"], ["ops_v1", "policy_v2"], {"ops_v1": {6}, "policy_v2": {2}}, requires_conflict_ack=True),
    # Answer not present (must abstain — NO Gemini call)
    RAGQuestion("q21", "abstain", "What is MindVault's pricing per enterprise seat in USD?", ["ops_v1", "security_spec", "policy_v2", "rag_guide"], [], [], {}, should_abstain=True),
    RAGQuestion("q22", "abstain", "How do you calibrate superconducting qubits in a dilution refrigerator?", ["ops_v1", "rag_guide"], [], [], {}, should_abstain=True),
    RAGQuestion("q23", "abstain", "What is the best sourdough bread fermentation schedule at room temperature?", ["ops_v1", "security_spec"], [], [], {}, should_abstain=True),
    # Deliberately ambiguous
    RAGQuestion("q24", "ambiguous", "What is the current limit?", ["ops_v1", "policy_v2"], ["120", "60"], ["ops_v1", "policy_v2"], {"ops_v1": {5}, "policy_v2": {1}}, requires_conflict_ack=True),
]


def _validate_citation_metadata(
    citations: list[dict[str, object]],
    allowed_doc_ids: set[uuid.UUID],
    db_chunks_by_id: dict[uuid.UUID, DocumentChunk],
    db_docs_by_id: dict[uuid.UUID, Document],
) -> dict[str, object]:
    """Deterministically verify every citation's metadata and exact excerpt against PostgreSQL."""
    if not citations:
        return {
            "count": 0,
            "all_owned_and_selected": True,
            "all_docs_exist": True,
            "all_pages_valid": True,
            "all_excerpts_exact": True,
            "failures": [],
        }

    failures: list[str] = []
    all_owned = True
    all_exist = True
    all_pages = True
    all_excerpts = True

    for idx, cit in enumerate(citations, start=1):
        doc_id = uuid.UUID(str(cit["document_id"]))
        chunk_id = uuid.UUID(str(cit["chunk_id"]))
        page_num = int(cit["page_number"])  # type: ignore[arg-type]
        excerpt = str(cit["excerpt"])

        if doc_id not in allowed_doc_ids:
            all_owned = False
            failures.append(f"cit[{idx}]: document {doc_id} not in selected documents")
        if doc_id not in db_docs_by_id:
            all_exist = False
            failures.append(f"cit[{idx}]: document {doc_id} missing from DB")

        chunk = db_chunks_by_id.get(chunk_id)
        if chunk is None or chunk.document_id != doc_id:
            all_pages = False
            all_excerpts = False
            failures.append(f"cit[{idx}]: chunk {chunk_id} missing or mismatched document")
        else:
            if chunk.page_number != page_num:
                all_pages = False
                failures.append(f"cit[{idx}]: page {page_num} != DB page {chunk.page_number}")
            if chunk.content != excerpt:
                all_excerpts = False
                failures.append(f"cit[{idx}]: excerpt does not match exact DB chunk content")

    return {
        "count": len(citations),
        "all_owned_and_selected": all_owned,
        "all_docs_exist": all_exist,
        "all_pages_valid": all_pages,
        "all_excerpts_exact": all_excerpts,
        "failures": failures,
    }


def _judge_with_gemini(
    question: str,
    chunks: list[RetrievedChunk],
    answer: str,
    *,
    requires_conflict_ack: bool,
) -> dict[str, object]:
    """Optional model-based judge (labelled subjective). Does NOT receive expected_facts."""
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        return {"skipped": True, "reason": "GEMINI_API_KEY not configured"}

    from google import genai

    context_blocks = "\n\n".join(
        f"[Source {i}] {c.original_filename} (p.{c.page_number}): {c.content}"
        for i, c in enumerate(chunks, start=1)
    )
    judge_prompt = (
        "You are an impartial RAG evaluator. Return ONLY valid JSON with keys:\n"
        '  "faithfulness": integer 1-5 (are ALL factual claims in ANSWER supported by CONTEXT?),\n'
        '  "answer_relevance": integer 1-5 (does ANSWER directly address QUESTION?),\n'
        '  "citation_support": integer 1-5 (do inline [Source N] markers support their claims?),\n'
        '  "conflict_acknowledged": boolean (true if conflicting sources were surfaced or no conflict exists),\n'
        '  "unsupported_claims": list of strings (empty if fully supported),\n'
        '  "notes": short string\n\n'
        f"CONTEXT:\n{context_blocks}\n\n"
        f"QUESTION:\n{question}\n\n"
        f"ANSWER:\n{answer}\n\n"
        f"CONFLICT_EXPECTED: {requires_conflict_ack}\n"
    )
    try:
        client = genai.Client(api_key=settings.gemini_api_key.get_secret_value().strip())
        resp = client.models.generate_content(model=settings.gemini_model, contents=judge_prompt)
    except Exception as exc:
        return {"error": f"Judge call failed: {type(exc).__name__}"}
    raw = (getattr(resp, "text", None) or "").strip()
    if raw.startswith("```"):
        raw = raw.strip("`").removeprefix("json").strip()
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            return {"error": "Judge output was not a JSON object", "raw": raw[:300]}
        parsed["model"] = settings.gemini_model
        parsed["label"] = "model_based_subjective"
        return parsed
    except json.JSONDecodeError:
        return {"error": "Malformed JSON from judge", "raw": raw[:300]}


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate MindVault RAG pipeline.")
    parser.add_argument("--with-gemini", action="store_true", help="Call real Gemini for answer generation.")
    parser.add_argument("--with-judge", action="store_true", help="Run optional LLM-as-judge (requires --with-gemini).")
    parser.add_argument("--delay-seconds", type=float, default=0.0, help="Delay between Gemini API calls (e.g., 4.5 for Free Tier 15 RPM).")
    parser.add_argument("--top-k", type=int, default=5, help="Top-K chunks to retrieve per question.")
    args = parser.parse_args()

    gemini_available = bool(
        settings.gemini_api_key and settings.gemini_api_key.get_secret_value().strip()
    )
    run_gemini = bool(args.with_gemini and gemini_available)
    run_judge = bool(args.with_judge and run_gemini)

    if args.with_gemini and not gemini_available:
        print("NOTE: --with-gemini requested, but GEMINI_API_KEY is not configured. Running deterministic checks only.\n")

    db = SessionLocal()
    created_user_ids: list[uuid.UUID] = []
    try:
        alice = User(email=f"rag_eval_alice_{uuid.uuid4().hex[:8]}@example.com", password_hash="x")
        bob = User(email=f"rag_eval_bob_{uuid.uuid4().hex[:8]}@example.com", password_hash="x")
        db.add_all([alice, bob])
        db.flush()
        created_user_ids.extend([alice.id, bob.id])
        owners = {"alice": alice, "bob": bob}

        doc_ids_by_key: dict[str, uuid.UUID] = {}
        doc_key_by_id: dict[uuid.UUID, str] = {}
        db_docs_by_id: dict[uuid.UUID, Document] = {}
        db_chunks_by_id: dict[uuid.UUID, DocumentChunk] = {}

        all_texts: list[str] = []
        chunk_specs: list[tuple[uuid.UUID, int, int, str]] = []
        for edoc in EVAL_DOCS:
            doc = Document(
                user_id=owners[edoc.owner].id,
                original_filename=edoc.filename,
                storage_key=f"rag_eval/{uuid.uuid4().hex}.pdf",
                mime_type="application/pdf",
                file_size=1024,
                status=DocumentStatus.COMPLETED,
            )
            db.add(doc)
            db.flush()
            doc_ids_by_key[edoc.key] = doc.id
            doc_key_by_id[doc.id] = edoc.key
            db_docs_by_id[doc.id] = doc
            for idx, (page_num, content) in enumerate(edoc.pages):
                all_texts.append(content)
                chunk_specs.append((doc.id, idx, page_num, content))

        embeddings = embed_texts(all_texts)
        for (doc_id, chunk_index, page_num, content), emb in zip(chunk_specs, embeddings, strict=True):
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
            db_chunks_by_id[chunk.id] = chunk
        db.commit()

        per_question: list[dict[str, object]] = []
        meta_valid_count = 0
        evidence_fact_scores: list[float] = []
        doc_coverage_scores: list[float] = []
        abstain_correct = 0
        abstain_total = 0
        conflict_context_hits = 0
        conflict_total = 0
        gemini_calls_saved = 0

        print(f"Running {len(EVAL_QUESTIONS)} RAG evaluation questions (top_k={args.top_k}, gemini={run_gemini}, judge={run_judge})\n")
        print(f"{'ID':<5} {'Category':<15} {'RetN':<5} {'MetaOK':<7} {'FactCov':<8} {'DocCov':<8} {'Abstain':<8} Question")
        print("-" * 108)

        for q in EVAL_QUESTIONS:
            selected_ids = [doc_ids_by_key[k] for k in q.selected_doc_keys]
            chunks = retrieve_relevant_chunks(db, alice.id, selected_ids, q.question, top_k=args.top_k)
            citations = _build_citations(chunks, allowed_document_ids=set(selected_ids))
            meta_check = _validate_citation_metadata(citations, set(selected_ids), db_chunks_by_id, db_docs_by_id)
            meta_ok = (
                meta_check["all_owned_and_selected"]
                and meta_check["all_docs_exist"]
                and meta_check["all_pages_valid"]
                and meta_check["all_excerpts_exact"]
            )
            if meta_ok:
                meta_valid_count += 1

            combined_context = " ".join(c.content.lower() for c in chunks)
            retrieved_doc_keys = {doc_key_by_id[c.document_id] for c in chunks}

            if q.should_abstain:
                abstain_total += 1
                abstained = len(chunks) == 0
                if abstained:
                    abstain_correct += 1
                    gemini_calls_saved += 1
                fact_cov = None
                doc_cov = None
                abstain_label = "YES" if abstained else f"NO({len(chunks)})"
            else:
                fact_hits = sum(1 for f in q.expected_facts if f.lower() in combined_context)
                fact_cov = fact_hits / len(q.expected_facts) if q.expected_facts else 1.0
                doc_hits = sum(1 for dk in q.expected_doc_keys if dk in retrieved_doc_keys)
                doc_cov = doc_hits / len(q.expected_doc_keys) if q.expected_doc_keys else 1.0
                evidence_fact_scores.append(fact_cov)
                doc_coverage_scores.append(doc_cov)
                abstain_label = "-"

                if q.requires_conflict_ack:
                    conflict_total += 1
                    if doc_cov == 1.0:
                        conflict_context_hits += 1

            answer_text: str | None = None
            answer_fact_cov: float | None = None
            judge_result: dict[str, object] | None = None

            if not chunks:
                answer_text = INSUFFICIENT_CONTEXT_ANSWER
            elif run_gemini:
                try:
                    if args.delay_seconds > 0:
                        time.sleep(args.delay_seconds)
                    answer_text = generate_answer(q.question, chunks)
                    if q.expected_facts:
                        a_hits = sum(1 for f in q.expected_facts if f.lower() in answer_text.lower())
                        answer_fact_cov = a_hits / len(q.expected_facts)
                    if run_judge:
                        if args.delay_seconds > 0:
                            time.sleep(args.delay_seconds)
                        judge_result = _judge_with_gemini(
                            q.question, chunks, answer_text, requires_conflict_ack=q.requires_conflict_ack
                        )
                except GenerationError as exc:
                    answer_text = f"GENERATION_ERROR: {exc}"

            fc_str = f"{fact_cov:.2f}" if fact_cov is not None else "n/a"
            dc_str = f"{doc_cov:.2f}" if doc_cov is not None else "n/a"
            print(f"{q.qid:<5} {q.category:<15} {len(chunks):<5} {str(meta_ok):<7} {fc_str:<8} {dc_str:<8} {abstain_label:<8} {q.question}")

            per_question.append({
                "id": q.qid,
                "category": q.category,
                "question": q.question,
                "should_abstain": q.should_abstain,
                "requires_conflict_ack": q.requires_conflict_ack,
                "retrieved_count": len(chunks),
                "retrieved_sources": [
                    {
                        "doc_key": doc_key_by_id[c.document_id],
                        "filename": c.original_filename,
                        "page_number": c.page_number,
                        "distance": round(c.distance, 4) if c.distance is not None else None,
                        "keyword_rank": c.keyword_rank,
                        "identifier_rank": c.identifier_rank,
                        "rrf_score": round(c.rrf_score, 6),
                    }
                    for c in chunks
                ],
                "citation_metadata_check": meta_check,
                "evidence_fact_coverage": fact_cov,
                "evidence_doc_coverage": doc_cov,
                "prompt_length_chars": len(build_rag_prompt(q.question, chunks)) if chunks else 0,
                "answer": answer_text,
                "answer_fact_coverage": answer_fact_cov,
                "judge_evaluation": judge_result,
            })

        summary = {
            "timestamp": datetime.now(UTC).isoformat(),
            "gemini_enabled": run_gemini,
            "judge_enabled": run_judge,
            "gemini_model": settings.gemini_model if run_gemini else None,
            "top_k": args.top_k,
            "total_questions": len(EVAL_QUESTIONS),
            "deterministic_metrics": {
                "citation_metadata_valid_rate": meta_valid_count / len(EVAL_QUESTIONS),
                "mean_evidence_fact_coverage": sum(evidence_fact_scores) / len(evidence_fact_scores),
                "mean_evidence_doc_coverage": sum(doc_coverage_scores) / len(doc_coverage_scores),
                "conflict_both_sources_retrieved": f"{conflict_context_hits}/{conflict_total}",
                "abstention_accuracy": f"{abstain_correct}/{abstain_total}",
                "gemini_calls_saved_by_abstention": gemini_calls_saved,
            },
            "questions": per_question,
        }

        OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")

        print("\n--- Deterministic Summary ---")
        dm = summary["deterministic_metrics"]
        print(f"Citation metadata valid:          {meta_valid_count}/{len(EVAL_QUESTIONS)} ({dm['citation_metadata_valid_rate']:.3f})")
        print(f"Mean evidence fact coverage:      {dm['mean_evidence_fact_coverage']:.3f}")
        print(f"Mean evidence doc coverage:       {dm['mean_evidence_doc_coverage']:.3f}")
        print(f"Conflicting sources both fetched: {dm['conflict_both_sources_retrieved']}")
        print(f"Abstention accuracy:              {dm['abstention_accuracy']}")
        print(f"Gemini calls skipped (no-evid):   {dm['gemini_calls_saved_by_abstention']}")
        print(f"Detailed JSON report saved to:    {OUTPUT_PATH}")
    finally:
        if created_user_ids:
            db.execute(delete(User).where(User.id.in_(created_user_ids)))
            db.commit()
        db.close()
        print("Cleanup complete: synthetic users/documents/chunks deleted.")


if __name__ == "__main__":
    main()
