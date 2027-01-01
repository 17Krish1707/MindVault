"""Pydantic schemas for conversations, messages, and source citations."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.conversation import MessageRole
from app.schemas.document import DocumentResponse


class CitationResponse(BaseModel):
    """Structured citation pointing to the exact retrieved chunk and page."""

    document_id: uuid.UUID
    original_filename: str
    page_number: int
    chunk_id: uuid.UUID
    excerpt: str | None = None


class CreateConversationRequest(BaseModel):
    """Payload to start a new conversation over selected user documents."""

    title: str = Field(min_length=1, max_length=255)
    document_ids: list[uuid.UUID] = Field(min_length=1)


class CreateMessageRequest(BaseModel):
    """Payload for asking a question in an existing conversation."""

    question: str = Field(min_length=1, max_length=4000)


class MessageResponse(BaseModel):
    """Conversation message including structured citations for assistant replies."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    role: MessageRole
    content: str
    citations: list[CitationResponse] = Field(default_factory=list)
    created_at: datetime


class ConversationSummaryResponse(BaseModel):
    """Compact conversation item returned when listing conversations."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    documents: list[DocumentResponse]
    created_at: datetime
    updated_at: datetime


class ConversationDetailResponse(BaseModel):
    """Full conversation including selected documents and message history."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    documents: list[DocumentResponse]
    messages: list[MessageResponse]
    created_at: datetime
    updated_at: datetime


class AskQuestionResponse(BaseModel):
    """Response returned after asking a question in a conversation."""

    user_message: MessageResponse
    assistant_message: MessageResponse
    citations: list[CitationResponse]
