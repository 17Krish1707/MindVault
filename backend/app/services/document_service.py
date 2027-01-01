"""Document upload, retrieval, ownership enforcement, and deletion logic."""

import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.services.pdf_service import PDFExtractionError, extract_pages_from_bytes
from app.services.storage_service import delete_file, generate_storage_key, save_file

PDF_MAGIC_PREFIX = b"%PDF-"
ALLOWED_PDF_MIME_TYPES = {
    "application/pdf",
    "application/x-pdf",
}


class DocumentValidationError(Exception):
    """Raised when an uploaded file fails validation rules."""


class DocumentTooLargeError(Exception):
    """Raised when an uploaded file exceeds the configured size limit."""


class DocumentNotFoundError(Exception):
    """Raised when a document does not exist or is not owned by the caller."""


def _sanitize_filename(filename: str | None) -> str:
    base_name = Path(filename or "document.pdf").name.strip()
    if not base_name:
        return "document.pdf"
    return base_name[:255]


def validate_pdf_upload(
    filename: str | None,
    content_type: str | None,
    data: bytes,
) -> str:
    """Validate uploaded PDF metadata and bytes; return sanitized filename."""
    clean_name = _sanitize_filename(filename)

    if not clean_name.lower().endswith(".pdf"):
        raise DocumentValidationError("Only PDF files (.pdf) are allowed")

    if content_type is not None:
        normalized_mime = content_type.split(";", 1)[0].strip().lower()
        if normalized_mime and normalized_mime not in ALLOWED_PDF_MIME_TYPES:
            raise DocumentValidationError("File MIME type must be application/pdf")

    if not data:
        raise DocumentValidationError("Uploaded file is empty")

    if len(data) > settings.max_upload_size_bytes:
        raise DocumentTooLargeError(
            f"File exceeds maximum size of {settings.max_upload_size_mb} MB"
        )

    if not data.startswith(PDF_MAGIC_PREFIX):
        raise DocumentValidationError("File content is not a valid PDF")

    return clean_name


def create_uploaded_document(
    db: Session,
    user_id: uuid.UUID,
    filename: str | None,
    content_type: str | None,
    data: bytes,
) -> Document:
    """Validate, persist to storage, extract basic page text, and save DB rows."""
    clean_name = validate_pdf_upload(filename, content_type, data)
    storage_key = generate_storage_key(".pdf")

    save_file(storage_key, data)

    document = Document(
        user_id=user_id,
        original_filename=clean_name,
        storage_key=storage_key,
        mime_type="application/pdf",
        file_size=len(data),
        status=DocumentStatus.PROCESSING,
    )

    try:
        pages = extract_pages_from_bytes(data)
    except PDFExtractionError as exc:
        document.status = DocumentStatus.FAILED
        document.error_message = str(exc)
    else:
        document.status = DocumentStatus.COMPLETED
        document.error_message = None
        chunk_index = 0
        for page in pages:
            if not page.text:
                continue
            document.chunks.append(
                DocumentChunk(
                    chunk_index=chunk_index,
                    content=page.text,
                    page_number=page.page_number,
                    token_count=len(page.text.split()),
                )
            )
            chunk_index += 1

    db.add(document)
    try:
        db.commit()
    except Exception:
        db.rollback()
        delete_file(storage_key)
        raise

    db.refresh(document)
    return document


def list_user_documents(db: Session, user_id: uuid.UUID) -> list[Document]:
    """List documents owned by ``user_id``, newest first."""
    stmt = (
        select(Document)
        .where(Document.user_id == user_id)
        .order_by(Document.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


def get_user_document(
    db: Session,
    user_id: uuid.UUID,
    document_id: uuid.UUID,
) -> Document:
    """Return a single document if and only if owned by ``user_id``."""
    stmt = select(Document).where(
        Document.id == document_id,
        Document.user_id == user_id,
    )
    document = db.execute(stmt).scalar_one_or_none()
    if document is None:
        raise DocumentNotFoundError("Document not found")
    return document


def delete_user_document(
    db: Session,
    user_id: uuid.UUID,
    document_id: uuid.UUID,
) -> None:
    """Delete a user-owned document, its chunks, and its stored PDF file."""
    document = get_user_document(db, user_id, document_id)
    storage_key = document.storage_key

    db.delete(document)
    db.commit()
    delete_file(storage_key)
