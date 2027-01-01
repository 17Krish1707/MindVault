"""Tests for SQLAlchemy ORM model metadata, relationships, and constraints."""

from sqlalchemy import DateTime, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

import app.models  # noqa: F401 - register all models on Base.metadata
from app.db.base import Base
from app.models import (
    Conversation,
    Document,
    DocumentChunk,
    DocumentStatus,
    Message,
    MessageRole,
    User,
    conversation_documents,
)


def test_expected_tables_are_registered_on_metadata() -> None:
    expected_tables = {
        "users",
        "documents",
        "document_chunks",
        "conversations",
        "messages",
        "conversation_documents",
        "refresh_sessions",
    }
    assert expected_tables.issubset(set(Base.metadata.tables.keys()))


def test_entity_tables_use_uuid_primary_keys() -> None:
    for model in (User, Document, DocumentChunk, Conversation, Message):
        pk_cols = list(model.__table__.primary_key.columns)
        assert len(pk_cols) == 1
        assert isinstance(pk_cols[0].type, UUID)


def test_timestamps_are_timezone_aware() -> None:
    for model in (User, Document, DocumentChunk, Conversation, Message):
        created_at = model.__table__.c.created_at
        assert isinstance(created_at.type, DateTime)
        assert created_at.type.timezone is True

    for model in (User, Document, Conversation):
        updated_at = model.__table__.c.updated_at
        assert isinstance(updated_at.type, DateTime)
        assert updated_at.type.timezone is True


def test_user_email_is_unique_and_indexed() -> None:
    email_col = User.__table__.c.email
    assert email_col.unique is True
    assert email_col.index is True


def test_document_chunk_constraints_and_embedding_column() -> None:
    table = DocumentChunk.__table__
    assert "embedding" in table.c
    assert table.c.embedding.nullable is True
    assert table.c.embedding.type.dim == 384

    unique_constraints = [
        constraint
        for constraint in table.constraints
        if isinstance(constraint, UniqueConstraint)
    ]
    column_sets = {
        tuple(col.name for col in constraint.columns)
        for constraint in unique_constraints
    }
    assert ("document_id", "chunk_index") in column_sets


def test_conversation_documents_composite_primary_key_and_fks() -> None:
    pk_names = [col.name for col in conversation_documents.primary_key.columns]
    assert pk_names == ["conversation_id", "document_id"]

    for col in conversation_documents.columns:
        assert len(col.foreign_keys) == 1
        fk = next(iter(col.foreign_keys))
        assert fk.ondelete == "CASCADE"


def test_foreign_keys_use_cascade_delete() -> None:
    for table_name in ("documents", "document_chunks", "conversations", "messages"):
        table = Base.metadata.tables[table_name]
        fks = list(table.foreign_keys)
        assert fks
        for fk in fks:
            assert fk.ondelete == "CASCADE"


def test_relationships_have_expected_back_populates() -> None:
    assert User.documents.property.back_populates == "owner"
    assert Document.owner.property.back_populates == "documents"
    assert User.conversations.property.back_populates == "owner"
    assert Conversation.owner.property.back_populates == "conversations"
    assert Document.chunks.property.back_populates == "document"
    assert DocumentChunk.document.property.back_populates == "chunks"
    assert Conversation.messages.property.back_populates == "conversation"
    assert Message.conversation.property.back_populates == "messages"
    assert Conversation.documents.property.back_populates == "conversations"
    assert Document.conversations.property.back_populates == "documents"


def test_enum_values_match_specification() -> None:
    assert [s.value for s in DocumentStatus] == [
        "pending",
        "processing",
        "completed",
        "failed",
    ]
    assert [r.value for r in MessageRole] == ["user", "assistant"]
