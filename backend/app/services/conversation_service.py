"""Conversation management and RAG question-answering service."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.conversation import Conversation, Message, MessageRole
from app.models.document import Document
from app.services.generation_service import generate_answer
from app.services.retrieval_service import RetrievedChunk, retrieve_relevant_chunks


class ConversationNotFoundError(Exception):
    """Raised when a conversation does not exist or is not owned by the caller."""


class InvalidDocumentSelectionError(Exception):
    """Raised when selected document IDs are empty, missing, or unowned."""


def _build_citations(
    chunks: list[RetrievedChunk],
    allowed_document_ids: set[uuid.UUID] | None = None,
) -> list[dict[str, object]]:
    """Construct verified citation dictionaries solely from retrieved chunks.

    Deduplicates by ``chunk_id`` and enforces membership in ``allowed_document_ids``
    when provided so citations can never reference unowned or unselected documents.
    """
    seen_chunk_ids: set[uuid.UUID] = set()
    citations: list[dict[str, object]] = []
    for chunk in chunks:
        if allowed_document_ids is not None and chunk.document_id not in allowed_document_ids:
            continue
        if chunk.chunk_id in seen_chunk_ids:
            continue
        seen_chunk_ids.add(chunk.chunk_id)
        citations.append(
            {
                "document_id": str(chunk.document_id),
                "original_filename": chunk.original_filename,
                "page_number": chunk.page_number,
                "chunk_id": str(chunk.chunk_id),
                "excerpt": chunk.content,
            }
        )
    return citations


def create_conversation(
    db: Session,
    user_id: uuid.UUID,
    title: str,
    document_ids: list[uuid.UUID],
) -> Conversation:
    """Create a conversation linked to verified user-owned documents."""
    clean_title = title.strip()
    if not clean_title:
        raise ValueError("Conversation title cannot be blank")

    unique_doc_ids = list(dict.fromkeys(document_ids))
    if not unique_doc_ids:
        raise InvalidDocumentSelectionError("Select at least one document")

    stmt = select(Document).where(
        Document.user_id == user_id,
        Document.id.in_(unique_doc_ids),
    )
    owned_docs = list(db.execute(stmt).scalars().all())
    if len(owned_docs) != len(unique_doc_ids):
        raise InvalidDocumentSelectionError(
            "One or more selected documents were not found"
        )

    conversation = Conversation(
        user_id=user_id,
        title=clean_title,
        documents=owned_docs,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return conversation


def list_user_conversations(db: Session, user_id: uuid.UUID) -> list[Conversation]:
    """List conversations owned by ``user_id``, newest first."""
    stmt = (
        select(Conversation)
        .options(selectinload(Conversation.documents))
        .where(Conversation.user_id == user_id)
        .order_by(Conversation.updated_at.desc(), Conversation.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


def get_user_conversation(
    db: Session,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
) -> Conversation:
    """Return a conversation owned by ``user_id`` with documents and messages."""
    stmt = (
        select(Conversation)
        .options(
            selectinload(Conversation.documents),
            selectinload(Conversation.messages),
        )
        .where(
            Conversation.id == conversation_id,
            Conversation.user_id == user_id,
        )
    )
    conversation = db.execute(stmt).scalar_one_or_none()
    if conversation is None:
        raise ConversationNotFoundError("Conversation not found")
    return conversation


def ask_conversation_question(
    db: Session,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    question: str,
) -> tuple[Message, Message, list[dict[str, object]]]:
    """Retrieve context, generate a grounded answer, and persist both messages atomically."""
    clean_question = question.strip()
    if not clean_question:
        raise ValueError("Question cannot be blank")

    conversation = get_user_conversation(db, user_id, conversation_id)
    selected_doc_ids = [doc.id for doc in conversation.documents]

    chunks = retrieve_relevant_chunks(
        db=db,
        user_id=user_id,
        document_ids=selected_doc_ids,
        question=clean_question,
    )

    # Generate BEFORE committing any message rows so LLM failures leave no partial state.
    answer_text = generate_answer(clean_question, chunks)
    citations = _build_citations(chunks, allowed_document_ids=set(selected_doc_ids))

    user_message = Message(
        conversation_id=conversation.id,
        role=MessageRole.USER,
        content=clean_question,
        citations=[],
    )
    assistant_message = Message(
        conversation_id=conversation.id,
        role=MessageRole.ASSISTANT,
        content=answer_text,
        citations=citations,
    )

    db.add_all([user_message, assistant_message])
    db.commit()
    db.refresh(user_message)
    db.refresh(assistant_message)
    return user_message, assistant_message, citations
