"""Unit tests for Gemini grounded answer generation."""

import uuid
from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr

from app.core.config import settings
from app.services import generation_service
from app.services.generation_service import (
    INSUFFICIENT_CONTEXT_ANSWER,
    GenerationError,
    build_rag_prompt,
    generate_answer,
)
from app.services.retrieval_service import RetrievedChunk


def _sample_chunk() -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        original_filename="paper.pdf",
        page_number=3,
        content="Transformers rely on self-attention mechanisms.",
        distance=0.12,
    )


def test_build_rag_prompt_includes_grounding_rules_and_context() -> None:
    prompt = build_rag_prompt("What do transformers rely on?", [_sample_chunk()])

    assert "ONLY the provided document excerpts" in prompt
    assert "paper.pdf" in prompt
    assert "Page: 3" in prompt
    assert "self-attention mechanisms" in prompt
    assert "What do transformers rely on?" in prompt


def test_generate_answer_returns_safe_message_for_empty_context() -> None:
    assert generate_answer("Anything?", []) == INSUFFICIENT_CONTEXT_ANSWER


def test_generate_answer_uses_gemini_when_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        generation_service,
        "_call_gemini",
        lambda prompt: "They rely on self-attention.",
    )

    answer = generate_answer("What do transformers rely on?", [_sample_chunk()])
    assert answer == "They rely on self-attention."


def test_call_gemini_fails_safely_without_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", None)

    with pytest.raises(GenerationError, match="not configured"):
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
