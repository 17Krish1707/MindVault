"""Unit tests for sentence-aware PDF text chunking."""

from app.services.chunking_service import chunk_pages
from app.services.pdf_service import ExtractedPage


def test_chunk_pages_skips_empty_and_preserves_page_numbers() -> None:
    pages = [
        ExtractedPage(page_number=1, text="First page short sentence."),
        ExtractedPage(page_number=2, text="   \n\t  "),
        ExtractedPage(page_number=3, text="Third page sentence."),
    ]
    chunks = chunk_pages(pages, target_tokens=50, overlap_tokens=10)

    assert len(chunks) == 2
    assert chunks[0].chunk_index == 0
    assert chunks[0].page_number == 1
    assert chunks[1].chunk_index == 1
    assert chunks[1].page_number == 3


def test_chunk_pages_creates_overlapping_chunks_for_long_page() -> None:
    sentences = [f"Sentence{i} contains words alpha beta gamma delta epsilon." for i in range(12)]
    long_text = " ".join(sentences)
    pages = [ExtractedPage(page_number=4, text=long_text)]

    chunks = chunk_pages(pages, target_tokens=25, overlap_tokens=7)

    assert len(chunks) >= 3
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))
    assert all(c.page_number == 4 for c in chunks)
    # Overlap: trailing tokens of chunk 0 appear at the start of chunk 1.
    tail_words = chunks[0].content.split()[-7:]
    assert chunks[1].content.startswith(" ".join(tail_words))


def test_chunk_pages_handles_single_very_long_sentence() -> None:
    long_sentence = " ".join(f"word{i}" for i in range(120))
    pages = [ExtractedPage(page_number=2, text=long_sentence)]

    chunks = chunk_pages(pages, target_tokens=50, overlap_tokens=10)

    assert len(chunks) == 3
    assert all(c.page_number == 2 for c in chunks)
    assert chunks[0].token_count == 50
    assert chunks[1].content.startswith("word40")
