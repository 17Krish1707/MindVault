"""Conversation and RAG question-answering endpoints."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.dependencies import get_db
from app.models.conversation import Conversation
from app.models.user import User
from app.schemas.conversation import (
    AskQuestionResponse,
    CitationResponse,
    ConversationDetailResponse,
    ConversationSummaryResponse,
    CreateConversationRequest,
    CreateMessageRequest,
    MessageResponse,
)
from app.services.conversation_service import (
    ConversationNotFoundError,
    InvalidDocumentSelectionError,
    ask_conversation_question,
    create_conversation,
    get_user_conversation,
    list_user_conversations,
)
from app.services.embedding_service import EmbeddingError
from app.services.generation_service import GenerationError

router = APIRouter(prefix="/api/conversations", tags=["Conversations"])


@router.post(
    "",
    response_model=ConversationDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_new_conversation(
    payload: CreateConversationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Conversation:
    """Create a conversation bound to one or more owned documents."""
    try:
        return create_conversation(
            db=db,
            user_id=current_user.id,
            title=payload.title,
            document_ids=payload.document_ids,
        )
    except InvalidDocumentSelectionError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get("", response_model=list[ConversationSummaryResponse])
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Conversation]:
    """List conversations belonging to the authenticated user (newest first)."""
    return list_user_conversations(db, current_user.id)


@router.get("/{conversation_id}", response_model=ConversationDetailResponse)
def get_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Conversation:
    """Return a conversation with its selected documents and message history."""
    try:
        return get_user_conversation(db, current_user.id, conversation_id)
    except ConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post(
    "/{conversation_id}/messages",
    response_model=AskQuestionResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_message(
    conversation_id: uuid.UUID,
    payload: CreateMessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AskQuestionResponse:
    """Ask a question grounded in the conversation's selected documents."""
    try:
        user_msg, assistant_msg, citations = ask_conversation_question(
            db=db,
            user_id=current_user.id,
            conversation_id=conversation_id,
            question=payload.question,
        )
    except ConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except EmbeddingError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Search indexing service is temporarily unavailable",
        ) from exc
    except GenerationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return AskQuestionResponse(
        user_message=MessageResponse.model_validate(user_msg),
        assistant_message=MessageResponse.model_validate(assistant_msg),
        citations=[CitationResponse.model_validate(c) for c in citations],
    )
