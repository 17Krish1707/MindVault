import { useEffect, useState, type FormEvent } from 'react';
import {
  askQuestion,
  createConversation,
  getConversation,
  listConversations,
  type ConversationDetail,
  type ConversationSummary,
} from '../api/conversations';
import { listDocuments, type DocumentItem } from '../api/documents';

export function ChatWorkspace() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activeConversation, setActiveConversation] =
    useState<ConversationDetail | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [question, setQuestion] = useState('');

  const [loadingList, setLoadingList] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([listConversations(), listDocuments()])
      .then(([convs, docs]) => {
        if (!active) return;
        setConversations(convs);
        setDocuments(docs.filter((doc) => doc.status === 'completed'));
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load chat workspace data.',
        );
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSelectConversation = async (conversationId: string) => {
    setError(null);
    setLoadingConversation(true);
    setShowCreateForm(false);
    try {
      const detail = await getConversation(conversationId);
      setActiveConversation(detail);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to open conversation.',
      );
    } finally {
      setLoadingConversation(false);
    }
  };

  const toggleDocument = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId)
        ? prev.filter((id) => id !== docId)
        : [...prev, docId],
    );
  };

  const handleCreateConversation = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim() || selectedDocIds.length === 0) {
      setError('Enter a title and select at least one document.');
      return;
    }

    setError(null);
    setCreating(true);
    try {
      const created = await createConversation(newTitle.trim(), selectedDocIds);
      setConversations((prev) => [created, ...prev]);
      setActiveConversation(created);
      setNewTitle('');
      setSelectedDocIds([]);
      setShowCreateForm(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not create conversation.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleAsk = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeConversation || !question.trim()) return;

    const currentQuestion = question.trim();
    setError(null);
    setSending(true);
    try {
      const result = await askQuestion(activeConversation.id, currentQuestion);
      setActiveConversation((prev) =>
        prev
          ? {
              ...prev,
              messages: [
                ...prev.messages,
                result.user_message,
                result.assistant_message,
              ],
            }
          : prev,
      );
      setQuestion('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate an answer.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Conversations
          </h2>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowCreateForm((v) => !v);
            }}
            className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-indigo-700"
          >
            {showCreateForm ? 'Close' : '+ New'}
          </button>
        </div>

        {loadingList ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading...</p>
        ) : conversations.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No conversations yet. Click &ldquo;+ New&rdquo; to start one.
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {conversations.map((conv) => (
              <li key={conv.id}>
                <button
                  type="button"
                  onClick={() => void handleSelectConversation(conv.id)}
                  className={`w-full rounded-lg px-3 py-2 text-left transition ${
                    activeConversation?.id === conv.id
                      ? 'bg-indigo-50 text-indigo-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="truncate text-sm font-medium">
                    {conv.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {conv.documents.length}{' '}
                    {conv.documents.length === 1 ? 'document' : 'documents'}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="flex min-h-[480px] flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {showCreateForm ? (
          <form
            onSubmit={(e) => void handleCreateConversation(e)}
            className="space-y-4"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                New Conversation
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Give your research thread a title and choose one or more
                indexed documents.
              </p>
            </div>

            <div>
              <label
                htmlFor="conv-title"
                className="block text-sm font-medium text-slate-700"
              >
                Title
              </label>
              <input
                id="conv-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Transformer architecture review"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700">
                Select Documents
              </span>
              {documents.length === 0 ? (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  No completed PDF documents found. Upload a PDF in the
                  Documents tab first.
                </p>
              ) : (
                <ul className="mt-2 space-y-2 rounded-lg border border-slate-200 p-3">
                  {documents.map((doc) => (
                    <li key={doc.id}>
                      <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={selectedDocIds.includes(doc.id)}
                          onChange={() => toggleDocument(doc.id)}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="truncate">{doc.original_filename}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="submit"
              disabled={creating || documents.length === 0}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create Conversation'}
            </button>
          </form>
        ) : loadingConversation ? (
          <div className="my-auto text-center text-sm text-slate-500">
            Loading conversation...
          </div>
        ) : !activeConversation ? (
          <div className="my-auto text-center">
            <h2 className="text-base font-semibold text-slate-800">
              Select or start a conversation
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Ask grounded questions across one or more uploaded PDF documents
              with page-level citations.
            </p>
          </div>
        ) : (
          <>
            <div className="border-b border-slate-200 pb-4">
              <h2 className="text-lg font-semibold text-slate-900">
                {activeConversation.title}
              </h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeConversation.documents.map((doc) => (
                  <span
                    key={doc.id}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600"
                  >
                    {doc.original_filename}
                  </span>
                ))}
              </div>
            </div>

            <div className="my-4 flex-1 space-y-4 overflow-y-auto pr-1">
              {activeConversation.messages.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Ask your first question about the selected documents below.
                </p>
              ) : (
                activeConversation.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-4 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'ml-8 bg-indigo-600 text-white'
                        : 'mr-8 border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                    {msg.role === 'assistant' && msg.citations.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2.5">
                        <span className="text-[11px] font-medium text-slate-500">
                          Sources:
                        </span>
                        {msg.citations.map((citation, index) => (
                          <span
                            key={`${citation.chunk_id}-${index}`}
                            title={`Chunk ${citation.chunk_id}`}
                            className="inline-flex items-center rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700"
                          >
                            {citation.original_filename} · p.{' '}
                            {citation.page_number}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {sending && (
                <div className="mr-8 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
                  Searching documents and generating answer...
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => void handleAsk(e)}
              className="mt-auto flex gap-2 border-t border-slate-200 pt-4"
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question about the selected documents..."
                disabled={sending}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !question.trim()}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
