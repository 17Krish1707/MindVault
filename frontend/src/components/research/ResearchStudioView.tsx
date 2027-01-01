import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  FileText,
  MessageSquareText,
  Plus,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  askQuestion,
  createConversation,
  getConversation,
  listConversations,
  type CitationItem,
  type ConversationDetail,
  type ConversationSummary,
} from '../../api/conversations';
import { listDocuments, type DocumentItem } from '../../api/documents';
import { EmptyState } from '../ui/EmptyState';

interface ResearchStudioViewProps {
  initialConversationId?: string | null;
  initialSelectedDocIds?: string[];
  onConsumeInitialState?: () => void;
}

export function ResearchStudioView({
  initialConversationId = null,
  initialSelectedDocIds = [],
  onConsumeInitialState,
}: ResearchStudioViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activeConversation, setActiveConversation] =
    useState<ConversationDetail | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(
    initialSelectedDocIds.length > 0,
  );
  const [newTitle, setNewTitle] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    initialSelectedDocIds,
  );
  const [question, setQuestion] = useState('');
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([listConversations(), listDocuments()])
      .then(async ([convs, docs]) => {
        if (!active) return;
        setConversations(convs);
        setDocuments(docs.filter((doc) => doc.status === 'completed'));

        if (initialConversationId) {
          setLoadingConversation(true);
          try {
            const detail = await getConversation(initialConversationId);
            if (active) setActiveConversation(detail);
          } catch (err) {
            if (active) {
              setError(
                err instanceof Error
                  ? err.message
                  : 'Unable to open conversation.',
              );
            }
          } finally {
            if (active) setLoadingConversation(false);
          }
        }

        if (initialConversationId || initialSelectedDocIds.length > 0) {
          onConsumeInitialState?.();
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load Research Studio data.',
        );
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });

    return () => {
      active = false;
    };
    // Initial deep-link props are intentionally consumed once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectConversation = async (conversationId: string) => {
    setError(null);
    setActiveCitation(null);
    setShowCreateForm(false);
    setLoadingConversation(true);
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
      setError('Enter a thread title and select at least one indexed PDF.');
      return;
    }

    setError(null);
    setCreating(true);
    try {
      const created = await createConversation(newTitle.trim(), selectedDocIds);
      setConversations((prev) => [created, ...prev]);
      setActiveConversation(created);
      setActiveCitation(null);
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
      if (result.citations.length > 0) {
        setActiveCitation(result.citations[0]);
      }
      setQuestion('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate an answer.',
      );
    } finally {
      setSending(false);
    }
  };

  // Collect unique citations from the active conversation for quick exploration.
  const conversationCitations: CitationItem[] = activeConversation
    ? activeConversation.messages.flatMap((msg) => msg.citations)
    : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e4e4e0] pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Grounded Q&amp;A
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            Research Studio
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Query multiple indexed PDFs and inspect the exact source pages
            behind every answer.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setError(null);
            setShowCreateForm(true);
          }}
          className="mv-btn-primary"
        >
          <Plus className="h-4 w-4" />
          <span>New Thread</span>
        </button>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3-pane Research Studio layout: 2-pane on laptop (1280px), 3-pane on wide desktop (1400px+) */}
      <div className="mv-studio-grid">
        {/* Left rail: threads */}
        <aside className="mv-card flex max-h-[680px] flex-col p-3.5">
          <div className="flex items-center justify-between border-b border-[#ecece7] px-1.5 pb-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Threads
            </h2>
            <span className="font-mono text-[11px] text-zinc-400">
              {conversations.length}
            </span>
          </div>

          <div className="mv-scroll mt-2.5 flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="space-y-2 p-1">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#f3f3f0]"
                  />
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <p className="px-2 py-8 text-center text-xs text-zinc-500">
                No threads yet. Create one to start querying your PDFs.
              </p>
            ) : (
              <ul className="space-y-1">
                {conversations.map((conv) => {
                  const isActive =
                    !showCreateForm && activeConversation?.id === conv.id;
                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => void handleSelectConversation(conv.id)}
                        className={`w-full rounded-lg px-2.5 py-2 text-left transition ${
                          isActive
                            ? 'bg-[#eef2ff] text-[#1e1b4b]'
                            : 'text-zinc-700 hover:bg-[#f3f3f0]'
                        }`}
                      >
                        <div className="truncate text-sm font-medium">
                          {conv.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {conv.documents.length}{' '}
                          {conv.documents.length === 1 ? 'source' : 'sources'}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Center pane: workspace / create / Q&A stream */}
        <section className="mv-card flex min-h-[540px] max-h-[680px] flex-col overflow-hidden">
          {showCreateForm ? (
            <form
              onSubmit={(e) => void handleCreateConversation(e)}
              className="flex flex-1 flex-col gap-5 overflow-y-auto p-6"
            >
              <div className="border-b border-[#ecece7] pb-4">
                <h2 className="text-lg font-semibold text-zinc-900">
                  Start a new research thread
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Select which indexed PDF documents MindVault should search
                  when answering your questions.
                </p>
              </div>

              <div>
                <label
                  htmlFor="thread-title"
                  className="block text-sm font-medium text-zinc-700"
                >
                  Thread title
                </label>
                <input
                  id="thread-title"
                  name="title"
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Literature review — Attention mechanisms"
                  className="mv-input mt-1.5"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-zinc-700">
                    Grounding sources
                  </span>
                  <span className="text-xs text-zinc-500">
                    {selectedDocIds.length} selected
                  </span>
                </div>

                {documents.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-800">
                    No indexed PDF documents are available yet. Upload a PDF in
                    the Documents library first.
                  </p>
                ) : (
                  <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-[#e4e4e0] bg-[#f8f8f6] p-2.5">
                    {documents.map((doc) => {
                      const checked = selectedDocIds.includes(doc.id);
                      return (
                        <li key={doc.id}>
                          <label
                            className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition ${
                              checked
                                ? 'border-[#c7d2fe] bg-white text-zinc-900'
                                : 'border-transparent text-zinc-700 hover:bg-white/70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDocument(doc.id)}
                              className="h-4 w-4 rounded border-zinc-300 text-[#3730a3] focus:ring-[#3730a3]"
                            />
                            <FileText className="h-4 w-4 shrink-0 text-[#3730a3]" />
                            <span className="truncate">
                              {doc.original_filename}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="flex items-center gap-2.5 border-t border-[#ecece7] pt-4">
                <button
                  type="submit"
                  disabled={creating || documents.length === 0}
                  className="mv-btn-primary"
                >
                  {creating ? 'Creating thread…' : 'Create Thread'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="mv-btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : loadingConversation ? (
            <div className="my-auto p-6 text-center text-sm text-zinc-500">
              Loading research thread…
            </div>
          ) : !activeConversation ? (
            <div className="my-auto p-6">
              <EmptyState
                icon={Sparkles}
                title="Select or create a research thread"
                description="Choose an existing conversation in Threads, or start a new thread over one or more indexed PDFs."
                action={
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="mv-btn-primary"
                  >
                    <Plus className="h-4 w-4" />
                    <span>New Thread</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
              {/* Active thread header */}
              <div className="border-b border-[#e4e4e0] bg-[#f8f8f6]/60 px-6 py-4">
                <h2 className="text-base font-semibold text-zinc-900">
                  {activeConversation.title}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Sources:
                  </span>
                  {activeConversation.documents.map((doc) => (
                    <span
                      key={doc.id}
                      className="inline-flex items-center gap-1 rounded-md border border-[#e4e4e0] bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700"
                    >
                      <FileText className="h-3 w-3 text-[#3730a3]" />
                      {doc.original_filename}
                    </span>
                  ))}
                </div>
              </div>

              {/* Message stream — editorial Q&A blocks */}
              <div className="mv-scroll flex-1 space-y-5 overflow-y-auto px-6 py-5">
                {activeConversation.messages.length === 0 ? (
                  <EmptyState
                    icon={MessageSquareText}
                    title="Ready for your first question"
                    description="MindVault retrieves the most relevant passages from the selected PDFs and generates a cited answer."
                  />
                ) : (
                  activeConversation.messages.map((msg) =>
                    msg.role === 'user' ? (
                      <div key={msg.id} className="space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Question
                        </div>
                        <div className="rounded-xl border border-[#e4e4e0] bg-[#f3f3f0] px-4 py-3 text-sm font-medium text-zinc-900">
                          {msg.content}
                        </div>
                      </div>
                    ) : (
                      <article
                        key={msg.id}
                        className="rounded-xl border border-[#e4e4e0] bg-white p-5 shadow-xs"
                      >
                        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#3730a3]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Grounded Answer</span>
                        </div>
                        <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-800">
                          {msg.content}
                        </div>

                        {msg.citations.length > 0 && (
                          <div className="mt-4 border-t border-[#ecece7] pt-3">
                            <div className="mb-2 text-[11px] font-medium text-zinc-500">
                              Supporting citations (click to inspect)
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((citation, index) => {
                                const isFocused =
                                  activeCitation?.chunk_id === citation.chunk_id;
                                return (
                                  <button
                                    key={`${citation.chunk_id}-${index}`}
                                    type="button"
                                    onClick={() => setActiveCitation(citation)}
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                                      isFocused
                                        ? 'border-[#3730a3] bg-[#eef2ff] text-[#312e81]'
                                        : 'border-[#e4e4e0] bg-[#f8f8f6] text-zinc-700 hover:border-[#c7d2fe] hover:bg-[#eef2ff]/60'
                                    }`}
                                  >
                                    <span className="font-mono text-[10px] text-[#3730a3]">
                                      [{index + 1}]
                                    </span>
                                    <span className="max-w-[180px] truncate">
                                      {citation.original_filename}
                                    </span>
                                    <span className="text-zinc-400">·</span>
                                    <span>p. {citation.page_number}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </article>
                    ),
                  )
                )}

                {sending && (
                  <div className="rounded-xl border border-[#c7d2fe] bg-[#eef2ff]/60 px-4 py-3 text-sm text-[#3730a3]">
                    Retrieving relevant passages and drafting answer…
                  </div>
                )}
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => void handleAsk(e)}
                className="border-t border-[#e4e4e0] bg-[#f8f8f6]/60 p-4"
              >
                <div className="flex items-end gap-2">
                  <input
                    id="research-question"
                    name="question"
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a question grounded in the selected documents…"
                    disabled={sending}
                    className="mv-input flex-1"
                    aria-label="Research question"
                  />
                  <button
                    type="submit"
                    disabled={sending || !question.trim()}
                    className="mv-btn-primary shrink-0"
                  >
                    <Send className="h-4 w-4" />
                    <span>{sending ? 'Sending…' : 'Ask'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>

        {/* Right rail: Source Explorer (spans full width below on 1024-1399px, side rail on 1400px+) */}
        <aside className="mv-card mv-studio-explorer flex max-h-[680px] flex-col p-4">
          <div className="flex items-center gap-2 border-b border-[#ecece7] pb-3">
            <BookOpen className="h-4 w-4 text-[#3730a3]" strokeWidth={1.85} />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
              Source Explorer
            </h2>
          </div>

          <div className="mv-scroll mt-3 flex-1 space-y-4 overflow-y-auto">
            {activeCitation ? (
              <div className="rounded-lg border border-[#c7d2fe] bg-[#eef2ff]/50 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3730a3]">
                  Selected Citation
                </div>
                <div className="mt-1.5 break-words text-sm font-semibold text-zinc-900">
                  {activeCitation.original_filename}
                </div>
                <div className="mt-2 flex items-center gap-2 text-xs text-zinc-600">
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#3730a3] border border-[#c7d2fe]">
                    Page {activeCitation.page_number}
                  </span>
                </div>
                <div className="mt-2 font-mono text-[10px] text-zinc-500 break-all">
                  Chunk ID: {activeCitation.chunk_id}
                </div>
                <p className="mt-3 border-t border-[#c7d2fe]/70 pt-2.5 text-[11px] leading-relaxed text-zinc-600">
                  Inline PDF page viewing and text bounding-box highlighting
                  will be connected here in a future milestone.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[#d4d4ce] bg-[#f8f8f6] p-3.5 text-xs leading-relaxed text-zinc-500">
                Click any citation badge in a generated answer to inspect its
                source document and page reference here.
              </div>
            )}

            {activeConversation && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Attached Sources ({activeConversation.documents.length})
                </h3>
                <ul className="mt-2 space-y-1.5">
                  {activeConversation.documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center gap-2 rounded-md border border-[#e4e4e0] bg-white px-2.5 py-2 text-xs text-zinc-700"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#3730a3]" />
                      <span className="truncate">{doc.original_filename}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {conversationCitations.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Thread Citations ({conversationCitations.length})
                </h3>
                <ul className="mt-2 space-y-1">
                  {conversationCitations.map((citation, idx) => (
                    <li key={`${citation.chunk_id}-rail-${idx}`}>
                      <button
                        type="button"
                        onClick={() => setActiveCitation(citation)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition ${
                          activeCitation?.chunk_id === citation.chunk_id
                            ? 'bg-[#eef2ff] text-[#312e81]'
                            : 'text-zinc-600 hover:bg-[#f3f3f0]'
                        }`}
                      >
                        <span className="truncate">
                          {citation.original_filename}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                          p.{citation.page_number}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
