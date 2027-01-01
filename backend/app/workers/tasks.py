"""Celery tasks for asynchronous PDF document ingestion."""

import uuid

from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.db.session import SessionLocal
from app.services.document_service import (
    PermanentIngestionError,
    TransientIngestionError,
    mark_document_failed,
    process_document_ingestion,
)
from app.workers.celery_app import celery_app


@celery_app.task(
    bind=True,
    name="documents.ingest",
    max_retries=settings.celery_task_max_retries,
)
def ingest_document_task(
    self,
    document_id: str,
    force: bool = False,
) -> dict[str, str]:
    """Extract, chunk, embed, and atomically mark an uploaded PDF as Ready."""
    try:
        doc_uuid = uuid.UUID(document_id)
    except ValueError:
        return {"status": "failed", "reason": "invalid_document_id"}

    with SessionLocal() as db:
        try:
            outcome = process_document_ingestion(db, doc_uuid, force=force)
            return outcome
        except PermanentIngestionError as exc:
            mark_document_failed(db, doc_uuid, str(exc))
            return {"status": "failed", "reason": str(exc)}
        except (TransientIngestionError, SQLAlchemyError) as exc:
            db.rollback()
            retries = self.request.retries
            max_retries = settings.celery_task_max_retries
            if retries < max_retries:
                countdown = settings.celery_retry_backoff_seconds * (2**retries)
                raise self.retry(exc=exc, countdown=countdown) from exc

            safe_message = (
                str(exc)
                if isinstance(exc, TransientIngestionError)
                else "Database error occurred while processing the document. Please retry."
            )
            mark_document_failed(db, doc_uuid, safe_message)
            return {"status": "failed", "reason": safe_message}
