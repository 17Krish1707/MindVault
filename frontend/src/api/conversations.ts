import { apiFetch, extractErrorMessage } from './client';
import type { DocumentItem } from './documents';

export interface CitationItem {
  document_id: string;
  original_filename: string;
  page_number: number;
  chunk_id: string;
  excerpt?: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: CitationItem[];
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  documents: DocumentItem[];
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessage[];
}

export interface AskQuestionResponse {
  user_message: ChatMessage;
  assistant_message: ChatMessage;
  citations: CitationItem[];
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const response = await apiFetch('/api/conversations');
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to load conversations.'),
    );
  }
  return (await response.json()) as ConversationSummary[];
}

export async function createConversation(
  title: string,
  documentIds: string[],
): Promise<ConversationDetail> {
  const response = await apiFetch('/api/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, document_ids: documentIds }),
  });
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to create conversation.'),
    );
  }
  return (await response.json()) as ConversationDetail;
}

export async function getConversation(
  conversationId: string,
): Promise<ConversationDetail> {
  const response = await apiFetch(`/api/conversations/${conversationId}`);
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to load conversation.'),
    );
  }
  return (await response.json()) as ConversationDetail;
}

export async function askQuestion(
  conversationId: string,
  question: string,
): Promise<AskQuestionResponse> {
  const response = await apiFetch(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Failed to generate answer.'),
    );
  }
  return (await response.json()) as AskQuestionResponse;
}
