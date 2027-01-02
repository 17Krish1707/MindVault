"""Unit tests for Gemini grounded answer generation and citation integrity."""

import uuid
from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr

from app.core.config import settings
from app.services import generation_service
from app.services.conversation_service import _build_citations
from app.services.generation_service import (
    INSUFFICIENT_CONTEXT_ANSWER,
    GenerationError,
    build_rag_prompt,
    generate_answer,
)
from app.services.retrieval_service import RetrievedChunk


def _sample_chunk(
    *,
    doc_id: uuid.UUID | None = None,
    filename: str = "paper.pdf",
    page_number: int = 3,
    content: str = "Transformers rely on self-attention mechanisms.",
) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=doc_id or uuid.uuid4(),
        original_filename=filename,
        page_number=page_number,
        content=content,
        distance=0.12,
    )


def test_build_rag_prompt_includes_grounding_conflict_and_citation_rules() -> None:
    c1 = _sample_chunk(filename="ops_v1.pdf", page_number=5, content="Limit is 120 req/min.")
    c2 = _sample_chunk(filename="policy_v2.pdf", page_number=1, content="Limit is 60 req/min.")

    prompt = build_rag_prompt("What is the API rate limit?", [c1, c2])

    assert "ONLY the provided document excerpts" in prompt
    assert "[Source 1] Document: ops_v1.pdf | Page: 5" in prompt
    assert "[Source 2] Document: policy_v2.pdf | Page: 1" in prompt
    assert "conflict" in prompt.lower()
    assert "partial evidence" in prompt.lower()
    assert "Limit is 120 req/min." in prompt
    assert "Limit is 60 req/min." in prompt
    assert "What is the API rate limit?" in prompt


def test_generate_answer_returns_safe_message_and_skips_gemini_for_empty_context(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_mock = MagicMock(side_effect=AssertionError("Gemini must not be called"))
    monkeypatch.setattr(generation_service, "_call_gemini", call_mock)

    answer = generate_answer("Anything?", [])
    assert answer == INSUFFICIENT_CONTEXT_ANSWER
    call_mock.assert_not_called()


def test_generate_answer_uses_gemini_when_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        generation_service,
        "_call_gemini",
        lambda prompt: "They rely on self-attention [Source 1].",
    )

    answer = generate_answer("What do transformers rely on?", [_sample_chunk()])
    assert answer == "They rely on self-attention [Source 1]."


def test_call_gemini_fails_safely_without_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", None)

    with pytest.raises(GenerationError, match="not configured"):
        generate_answer("Question?", [_sample_chunk()])


def test_call_gemini_rejects_malformed_or_empty_model_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", SecretStr("fake-key-for-test"))

    for bad_text in (None, "", "   "):
        mock_genai = MagicMock()
        mock_resp = MagicMock()
        mock_resp.text = bad_text
        mock_genai.Client.return_value.models.generate_content.return_value = mock_resp
        monkeypatch.setitem(__import__("sys").modules, "google.genai", mock_genai)
        monkeypatch.setattr(__import__("google"), "genai", mock_genai, raising=False)

        with pytest.raises(GenerationError, match="empty answer"):
            generate_answer("Question?", [_sample_chunk()])


def test_call_gemini_hides_provider_error_details(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", SecretStr("fake-key-do-not-leak"))

    mock_genai = MagicMock()
    mock_genai.Client.return_value.models.generate_content.side_effect = RuntimeError(
        "upstream failure fake-key-do-not-leak"
    )
    monkeypatch.setitem(__import__("sys").modules, "google.genai", mock_genai)
    monkeypatch.setattr(__import__("google"), "genai", mock_genai, raising=False)

    with pytest.raises(GenerationError) as exc_info:
        generate_answer("Question?", [_sample_chunk()])

    assert "fake-key-do-not-leak" not in str(exc_info.value)


def test_build_citations_enforces_selection_deduplicates_and_preserves_multidoc() -> None:
    doc_a = uuid.uuid4()
    doc_b = uuid.uuid4()
    doc_unowned = uuid.uuid4()

    c_a1 = _sample_chunk(doc_id=doc_a, filename="a.pdf", page_number=2, content="Fact A.")
    c_a1_dup = RetrievedChunk(
        chunk_id=c_a1.chunk_id,
        document_id=doc_a,
        original_filename="a.pdf",
        page_number=2,
        content="Fact A.",
    )
    c_b1 = _sample_chunk(doc_id=doc_b, filename="b.pdf", page_number=7, content="Fact B.")
    c_other = _sample_chunk(doc_id=doc_unowned, filename="secret.pdf", page_number=1, content="Secret.")

    citations = _build_citations(
        [c_a1, c_a1_dup, c_other, c_b1],
        allowed_document_ids={doc_a, doc_b},
    )

    assert len(citations) == 2
    assert citations[0] == {
        "document_id": str(doc_a),
        "original_filename": "a.pdf",
        "page_number": 2,
        "chunk_id": str(c_a1.chunk_id),
        "excerpt": "Fact A.",
    }
    assert citations[1] == {
        "document_id": str(doc_b),
        "original_filename": "b.pdf",
        "page_number": 7,
        "chunk_id": str(c_b1.chunk_id),
        "excerpt": "Fact B.",
    }
