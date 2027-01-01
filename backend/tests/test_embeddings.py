"""Unit tests for the lazy Sentence Transformers embedding service."""

from unittest.mock import MagicMock

import pytest

from app.core.config import settings
from app.services import embedding_service
from app.services.embedding_service import EmbeddingError, embed_query, embed_texts


def test_embed_texts_returns_batch_of_384_dim_vectors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_model = MagicMock()
    fake_model.encode.return_value = [
        [0.1] * settings.embedding_dimensions,
        [0.2] * settings.embedding_dimensions,
    ]
    monkeypatch.setattr(embedding_service, "_load_model", lambda: fake_model)

    vectors = embed_texts(["hello world", "second chunk"])

    assert len(vectors) == 2
    assert len(vectors[0]) == 384
    assert len(vectors[1]) == 384
    fake_model.encode.assert_called_once_with(
        ["hello world", "second chunk"],
        normalize_embeddings=True,
        show_progress_bar=False,
    )


def test_embed_texts_empty_input_returns_empty_list() -> None:
    assert embed_texts([]) == []


def test_embed_texts_rejects_unexpected_dimension(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_model = MagicMock()
    fake_model.encode.return_value = [[0.1] * 10]
    monkeypatch.setattr(embedding_service, "_load_model", lambda: fake_model)

    with pytest.raises(EmbeddingError, match="384"):
        embed_texts(["mismatch"])


def test_embed_query_rejects_blank_text() -> None:
    with pytest.raises(EmbeddingError, match="empty"):
        embed_query("   ")
