"""Lazy Sentence Transformers embedding service."""

from functools import lru_cache
from typing import Any

from app.core.config import settings


class EmbeddingError(Exception):
    """Raised when embedding generation fails or returns unexpected dimensions."""


@lru_cache(maxsize=1)
def _load_model() -> Any:
    """Lazily load and cache the shared SentenceTransformer model instance."""
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(settings.embedding_model)


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Generate normalized embeddings for a batch of texts."""
    if not texts:
        return []

    try:
        model = _load_model()
        raw_vectors = model.encode(
            texts,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
    except Exception as exc:
        raise EmbeddingError("Failed to generate text embeddings") from exc

    vectors = [
        [float(value) for value in vec]
        for vec in raw_vectors
    ]

    expected_dim = settings.embedding_dimensions
    for vec in vectors:
        if len(vec) != expected_dim:
            raise EmbeddingError(
                f"Expected {expected_dim}-dimensional embedding, got {len(vec)}"
            )

    return vectors


def embed_query(question: str) -> list[float]:
    """Generate a normalized embedding vector for a single search query."""
    cleaned = question.strip()
    if not cleaned:
        raise EmbeddingError("Cannot embed an empty query")
    return embed_texts([cleaned])[0]
