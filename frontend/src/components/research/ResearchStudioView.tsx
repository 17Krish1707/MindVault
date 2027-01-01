import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Highlighter,
  MessageSquareText,
  Plus,
  Send,
  Sparkles,
  X,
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
import { PdfSourceViewer, type HighlightStatus } from './PdfSourceViewer';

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

  // Source Explorer state
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<number>(1);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [highlightStatus, setHighlightStatus] = useState<HighlightStatus>('idle');
  const [mobileSourceOpen, setMobileSourceOpen] = useState(false);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDocumentInExplorer = (docId: string, page = 1) => {
    setActiveDocId(docId);
    setActivePage(Math.max(1, page));
    setActiveCitation(null);
    setHighlightStatus('idle');
    setMobileSourceOpen(true);
  };

  const selectCitation = (citation: CitationItem) => {
    setActiveCitation(citation);
    setActiveDocId(citation.document_id);
    setActivePage(Math.max(1, citation.page_number));
    setHighlightStatus('idle');
    setMobileSourceOpen(true);
  };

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
            if (active) {
              setActiveConversation(detail);
              setActiveDocId(detail.documents[0]?.id ?? null);
              setActivePage(1);
            }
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
    setHighlightStatus('idle');
    setShowCreateForm(false);
    setLoadingConversation(true);
    try {
      const detail = await getConversation(conversationId);
      setActiveConversation(detail);
      setActiveDocId(detail.documents[0]?.id ?? null);
      setActivePage(1);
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
      setActiveDocId(created.documents[0]?.id ?? null);
      setActivePage(1);
      setActiveCitation(null);
      setHighlightStatus('idle');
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
        const first = result.citations[0];
        setActiveCitation(first);
        setActiveDocId(first.document_id);
        setActivePage(Math.max(1, first.page_number));
        setHighlightStatus('idle');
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

  const conversationCitations: CitationItem[] = useMemo(
    () =>
      activeConversation
        ? activeConversation.messages.flatMap((msg) => msg.citations)
        : [],
    [activeConversation],
  );

  const activeCitationIndex = activeCitation
    ? conversationCitations.findIndex(
        (c) => c.chunk_id === activeCitation.chunk_id,
      )
    : -1;

  const activeDocument =
    activeConversation?.documents.find((doc) => doc.id === activeDocId) ??
    activeConversation?.documents[0] ??
    null;

  // Support multiple citations on the same page.
  const highlightExcerpts = useMemo(() => {
    if (!activeDocument) return [];
    const samePageExcerpts = conversationCitations
      .filter(
        (c) =>
          c.document_id === activeDocument.id &&
          c.page_number === activePage &&
          typeof c.excerpt === 'string' &&
          c.excerpt.trim().length > 0,
      )
      .map((c) => c.excerpt as string);

    if (
      activeCitation &&
      activeCitation.document_id === activeDocument.id &&
      activeCitation.page_number === activePage &&
      activeCitation.excerpt &&
      !samePageExcerpts.includes(activeCitation.excerpt)
    ) {
      return [activeCitation.excerpt, ...samePageExcerpts];
    }
    return samePageExcerpts;
  }, [activeDocument, activePage, activeCitation, conversationCitations]);

  const navigateCitation = (direction: -1 | 1) => {
    if (conversationCitations.length === 0) return;
    const base = activeCitationIndex === -1 ? 0 : activeCitationIndex;
    const nextIdx =
      (base + direction + conversationCitations.length) %
      conversationCitations.length;
    selectCitation(conversationCitations[nextIdx]);
  };

  const explorerContent = (
    <div className="flex h-full min-h-0 flex-col">
      {/* Source Explorer header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#ecece7] px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[#3730a3]" strokeWidth={1.85} />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
            Source Explorer
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          {conversationCitations.length > 1 && (
            <div className="flex items-center gap-0.5 rounded-md border border-[#e4e4e0] bg-[#f8f8f6] px-1 py-0.5">
              <button
                type="button"
                onClick={() => navigateCitation(-1)}
                aria-label="Previous citation"
                className="rounded p-0.5 text-zinc-500 hover:bg-white hover:text-zinc-900"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="px-1 font-mono text-[10px] text-zinc-600">
                {activeCitationIndex >= 0
                  ? `${activeCitationIndex + 1}/${conversationCitations.length}`
                  : `0/${conversationCitations.length}`}
              </span>
              <button
                type="button"
                onClick={() => navigateCitation(1)}
                aria-label="Next citation"
                className="rounded p-0.5 text-zinc-500 hover:bg-white hover:text-zinc-900"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setMobileSourceOpen(false)}
            aria-label="Close Source Explorer"
            className="mv-studio-drawer-only rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!activeConversation ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs leading-relaxed text-zinc-500">
          Open or create a research thread to preview attached PDFs and inspect
          supporting passages.
        </div>
      ) : (
        <>
          {/* Source document switcher */}
          <div className="border-b border-[#ecece7] px-3 py-2.5">
            <label htmlFor="source-doc-select" className="sr-only">
              Select source document
            </label>
            <select
              id="source-doc-select"
              name="sourceDocument"
              value={activeDocument?.id ?? ''}
              onChange={(e) => openDocumentInExplorer(e.target.value, 1)}
              className="mv-input py-1.5 text-xs font-medium"
            >
              {activeConversation.documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.original_filename}
                </option>
              ))}
            </select>
          </div>

          {/* Real PDF Reader */}
          <div className="min-h-[300px] flex-1 overflow-hidden">
            {activeDocument ? (
              <PdfSourceViewer
                key={activeDocument.id}
                documentId={activeDocument.id}
                filename={activeDocument.original_filename}
                targetPage={activePage}
                highlightExcerpts={highlightExcerpts}
                onHighlightStatusChange={setHighlightStatus}
              />
            ) : (
              <div className="p-6 text-center text-xs text-zinc-500">
                No source documents attached.
              </div>
            )}
          </div>

          {/* Selected citation evidence panel */}
          {activeCitation && (
            <div className="max-h-44 overflow-y-auto border-t border-[#c7d2fe] bg-[#eef2ff]/60 p-3.5 mv-scroll">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#3730a3]">
                  <Highlighter className="h-3.5 w-3.5" />
                  <span>Page {activeCitation.page_number} Evidence</span>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    highlightStatus === 'highlighted'
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-[#c7d2fe] bg-white text-[#3730a3]'
                  }`}
                >
                  {highlightStatus === 'highlighted'
                    ? 'Highlighted on page'
                    : activeCitation.excerpt
                      ? 'Excerpt shown below'
                      : 'Page reference'}
                </span>
              </div>

              {activeCitation.excerpt ? (
                <p className="mt-2 rounded-md border border-[#c7d2fe]/70 bg-white p-2.5 text-xs leading-relaxed text-zinc-700">
                  &ldquo;{activeCitation.excerpt}&rdquo;
                </p>
              ) : (
                <p className="mt-2 text-[11px] text-zinc-600">
                  Navigated to page {activeCitation.page_number} (no saved
                  excerpt for this older citation).
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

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
            Query multiple indexed PDFs and read the exact cited pages side by
            side.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeConversation && (
            <button
              type="button"
              onClick={() => setMobileSourceOpen(true)}
              className="mv-btn-secondary mv-studio-drawer-only"
            >
              <BookOpen className="h-4 w-4" />
              <span>Sources ({activeConversation.documents.length})</span>
            </button>
          )}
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
        </div>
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

      {/* Responsive Studio Grid: 1-col mobile, 2-col laptop, 3-col desktop (1400px+) */}
      <div className="mv-studio-grid">
        {/* Left rail: threads */}
        <aside className="mv-card flex max-h-[720px] flex-col p-3.5">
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
        <section className="mv-card flex min-h-[540px] max-h-[720px] flex-col overflow-hidden">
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
              <div className="border-b border-[#e4e4e0] bg-[#f8f8f6]/60 px-5 py-3.5">
                <h2 className="text-base font-semibold text-zinc-900">
                  {activeConversation.title}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Sources:
                  </span>
                  {activeConversation.documents.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => openDocumentInExplorer(doc.id, 1)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        activeDocument?.id === doc.id
                          ? 'border-[#c7d2fe] bg-[#eef2ff] text-[#3730a3]'
                          : 'border-[#e4e4e0] bg-white text-zinc-700 hover:border-[#c7d2fe]'
                      }`}
                    >
                      <FileText className="h-3 w-3 text-[#3730a3]" />
                      {doc.original_filename}
                    </button>
                  ))}
                </div>
              </div>

              {/* Message stream */}
              <div className="mv-scroll flex-1 space-y-5 overflow-y-auto px-5 py-5">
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
                              Supporting citations (click to open PDF page)
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((citation, index) => {
                                const isFocused =
                                  activeCitation?.chunk_id === citation.chunk_id;
                                return (
                                  <button
                                    key={`${citation.chunk_id}-${index}`}
                                    type="button"
                                    onClick={() => selectCitation(citation)}
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                                      isFocused
                                        ? 'border-[#3730a3] bg-[#eef2ff] text-[#312e81]'
                                        : 'border-[#e4e4e0] bg-[#f8f8f6] text-zinc-700 hover:border-[#c7d2fe] hover:bg-[#eef2ff]/60'
                                    }`}
                                  >
                                    <span className="font-mono text-[10px] text-[#3730a3]">
                                      [{index + 1}]
                                    </span>
                                    <span className="max-w-[170px] truncate">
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

        {/* Right rail: Source Explorer (inline 440px panel on 1400px+, slide-over drawer below) */}
        <aside className="mv-card mv-studio-explorer h-[720px] flex-col overflow-hidden">
          {explorerContent}
        </aside>
      </div>

      {/* Slide-over Source Explorer drawer for laptop / tablet / mobile (< 1400px) */}
      {mobileSourceOpen && (
        <div className="fixed inset-0 z-50 min-[1400px]:hidden">
          <div
            className="fixed inset-0 bg-zinc-900/35 backdrop-blur-[1px]"
            onClick={() => setMobileSourceOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-[#e4e4e0] bg-white shadow-2xl">
            {explorerContent}
          </aside>
        </div>
      )}
    </div>
  );
}
