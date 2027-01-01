"""Simple sentence-aware text chunking service preserving PDF page numbers."""

import re
from dataclasses import dataclass

from app.core.config import settings
from app.services.pdf_service import ExtractedPage

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


@dataclass(frozen=True)
class TextChunk:
    """Single text chunk ready for embedding and database storage."""

    chunk_index: int
    page_number: int
    content: str
    token_count: int


def _count_tokens(text: str) -> int:
    return len(text.split())


def _split_long_unit(words: list[str], target_tokens: int, overlap_tokens: int) -> list[str]:
    """Slice a single overly long sentence into overlapping word windows."""
    if not words:
        return []
    step = max(target_tokens - overlap_tokens, 1)
    chunks: list[str] = []
    start = 0
    while start < len(words):
        window = words[start : start + target_tokens]
        chunks.append(" ".join(window))
        if start + target_tokens >= len(words):
            break
        start += step
    return chunks


def _trailing_overlap_words(text: str, overlap_tokens: int) -> list[str]:
    if overlap_tokens <= 0:
        return []
    words = text.split()
    return words[-overlap_tokens:]


def _chunk_single_page(
    text: str,
    target_tokens: int,
    overlap_tokens: int,
) -> list[str]:
    normalized = " ".join(text.split())
    if not normalized:
        return []

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(normalized) if s.strip()]
    chunks: list[str] = []
    current_parts: list[str] = []
    current_tokens = 0

    for sentence in sentences:
        sentence_words = sentence.split()
        sentence_tokens = len(sentence_words)

        if sentence_tokens > target_tokens:
            if current_parts:
                chunk_text = " ".join(current_parts).strip()
                if chunk_text:
                    chunks.append(chunk_text)
                current_parts = []
                current_tokens = 0
            chunks.extend(
                _split_long_unit(sentence_words, target_tokens, overlap_tokens)
            )
            continue

        if current_tokens + sentence_tokens > target_tokens and current_parts:
            chunk_text = " ".join(current_parts).strip()
            chunks.append(chunk_text)

            overlap_words = _trailing_overlap_words(chunk_text, overlap_tokens)
            # Only prepend overlap if the sentence still fits with overlap.
            if overlap_words and len(overlap_words) + sentence_tokens <= target_tokens:
                current_parts = [" ".join(overlap_words), sentence]
                current_tokens = len(overlap_words) + sentence_tokens
            else:
                current_parts = [sentence]
                current_tokens = sentence_tokens
        else:
            current_parts.append(sentence)
            current_tokens += sentence_tokens

    if current_parts:
        chunk_text = " ".join(current_parts).strip()
        if chunk_text:
            chunks.append(chunk_text)

    return chunks


def chunk_pages(
    pages: list[ExtractedPage],
    target_tokens: int | None = None,
    overlap_tokens: int | None = None,
) -> list[TextChunk]:
    """Split extracted PDF pages into overlapping chunks while preserving page numbers."""
    target = settings.chunk_target_tokens if target_tokens is None else target_tokens
    overlap = settings.chunk_overlap_tokens if overlap_tokens is None else overlap_tokens

    if target <= 0:
        raise ValueError("target_tokens must be positive")
    if overlap < 0 or overlap >= target:
        raise ValueError("overlap_tokens must be >= 0 and < target_tokens")

    result: list[TextChunk] = []
    chunk_index = 0

    for page in pages:
        for chunk_text in _chunk_single_page(page.text, target, overlap):
            result.append(
                TextChunk(
                    chunk_index=chunk_index,
                    page_number=page.page_number,
                    content=chunk_text,
                    token_count=_count_tokens(chunk_text),
                )
            )
            chunk_index += 1

    return result
