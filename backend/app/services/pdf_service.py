"""Basic page-by-page PDF text extraction using PyMuPDF."""

from dataclasses import dataclass

import pymupdf


class PDFExtractionError(Exception):
    """Raised when a PDF cannot be opened or extracted safely."""


@dataclass(frozen=True)
class ExtractedPage:
    """Text extracted from a single PDF page (1-indexed page number)."""

    page_number: int
    text: str


def extract_pages_from_bytes(data: bytes) -> list[ExtractedPage]:
    """Extract text page by page from raw PDF bytes.

    Empty pages are preserved in the returned list with an empty string so
    page numbering remains accurate.
    """
    if not data:
        raise PDFExtractionError("PDF file is empty")

    try:
        pdf = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise PDFExtractionError("Could not read PDF file") from exc

    try:
        if pdf.is_encrypted:
            raise PDFExtractionError("Encrypted PDFs are not supported")

        if pdf.page_count == 0:
            raise PDFExtractionError("PDF contains no pages")

        pages: list[ExtractedPage] = []
        for index in range(pdf.page_count):
            page = pdf.load_page(index)
            text = (page.get_text("text") or "").strip()
            pages.append(ExtractedPage(page_number=index + 1, text=text))
        return pages
    except PDFExtractionError:
        raise
    except Exception as exc:
        raise PDFExtractionError("Failed to extract text from PDF") from exc
    finally:
        pdf.close()
