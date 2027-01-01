"""ORM models package.

Importing this package registers all tables on ``Base.metadata`` so Alembic
autogenerate and metadata checks always see the complete schema.
"""

from app.models.associations import conversation_documents
from app.models.conversation import Conversation, Message, MessageRole
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.models.refresh_session import RefreshSession
from app.models.user import User

__all__ = [
    "Conversation",
    "Document",
    "DocumentChunk",
    "DocumentStatus",
    "Message",
    "MessageRole",
    "RefreshSession",
    "User",
    "conversation_documents",
]
