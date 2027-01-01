import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSearch,
  FileText,
  Highlighter,
  Loader2,
  MessageSquare,
  Plus,
  Sparkles,
  Upload,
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
import { PdfSourceViewer, type HighlightStatus } from './PdfSourceViewer';

interface ResearchStudioViewProps {
  initialConversationId?: string | null;
  initialSelectedDocIds?: string[];
  onConsumeInitialState?: () => void;
  onGoToLibrary?: () => void;
}

export function ResearchStudioView({
  initialConversationId = null,
  initialSelectedDocIds = [],
  onConsumeInitialState,
  onGoToLibrary,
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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sources panel state
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<number>(1);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [highlightStatus, setHighlightStatus] = useState<HighlightStatus>('idle');
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDocumentInSources = (docId: string, page = 1) => {
    setActiveDocId(docId);
    setActivePage(Math.max(1, page));
    setActiveCitation(null);
    setHighlightStatus('idle');
    setSourceDrawerOpen(true);
  };

  const selectCitation = (citation: CitationItem) => {
    setActiveCitation(citation);
    setActiveDocId(citation.document_id);
    setActivePage(Math.max(1, citation.page_number));
    setHighlightStatus('idle');
    setSourceDrawerOpen(true);
  };

  const handleCopyAnswer = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(
        () => setCopiedId((cur) => (cur === id ? null : cur)),
        1600,
      );
    } catch {
      // Ignore clipboard permission failures.
    }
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
            : 'Unable to load your research workspace.',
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
      setError('Enter a session name and select at least one ready document.');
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
        err instanceof Error
          ? err.message
          : 'Could not start research session.',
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
        err instanceof Error ? err.message : 'Could not generate an answer.',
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

  const sourcesContent = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Sources header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#e5e1d8] bg-[#f9f8f5] px-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[#1d4a3d]" strokeWidth={1.85} />
          <h2 className="text-xs font-semibold text-[#181715]">Sources</h2>
        </div>

        <div className="flex items-center gap-1.5">
          {conversationCitations.length > 1 && (
            <div className="flex items-center gap-0.5 rounded-md border border-[#d3cdc0] bg-white px-1 py-0.5">
              <button
                type="button"
                onClick={() => navigateCitation(-1)}
                aria-label="Previous source"
                className="rounded p-0.5 text-[#5e5950] hover:bg-[#f3f1eb] hover:text-[#181715]"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="px-1 font-mono text-[10px] text-[#4e4a43]">
                {activeCitationIndex >= 0
                  ? `${activeCitationIndex + 1}/${conversationCitations.length}`
                  : `0/${conversationCitations.length}`}
              </span>
              <button
                type="button"
                onClick={() => navigateCitation(1)}
                aria-label="Next source"
                className="rounded p-0.5 text-[#5e5950] hover:bg-[#f3f1eb] hover:text-[#181715]"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSourceDrawerOpen(false)}
            aria-label="Close Sources"
            className="mv-studio-drawer-only rounded-md p-1 text-[#757067] hover:bg-[#e7e3da] hover:text-[#181715]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!activeConversation ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#f3f1eb] text-[#757067]">
            <FileSearch className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <p className="mt-3 text-sm font-medium text-[#181715]">
            Source viewer
          </p>
          <p className="mt-1 max-w-[230px] text-xs leading-relaxed text-[#757067]">
            Open a conversation and click any citation to jump right to the
            matching PDF page.
          </p>
        </div>
      ) : (
        <>
          {/* Source document switcher */}
          <div className="border-b border-[#e5e1d8] bg-[#f9f8f5] px-3 py-2">
            <label htmlFor="source-doc-select" className="sr-only">
              Select source document
            </label>
            <select
              id="source-doc-select"
              name="sourceDocument"
              value={activeDocument?.id ?? ''}
              onChange={(e) => openDocumentInSources(e.target.value, 1)}
              className="mv-input py-1.5 text-xs font-medium"
            >
              {activeConversation.documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.original_filename}
                </option>
              ))}
            </select>
          </div>

          {/* PDF Reader */}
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
              <div className="p-6 text-center text-xs text-[#757067]">
                No documents attached to this conversation.
              </div>
            )}
          </div>

          {/* Selected quote card */}
          {activeCitation && (
            <div className="mv-scroll mv-enter max-h-48 overflow-y-auto border-t border-[#e8c2b0] bg-[#fdf0ea] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#9e4f2b]">
                  <Highlighter className="h-3.5 w-3.5" />
                  <span>Page {activeCitation.page_number}</span>
                </div>
                <span className="rounded-full border border-[#e8c2b0] bg-white px-2 py-0.5 text-[10px] font-medium text-[#9e4f2b]">
                  {highlightStatus === 'highlighted'
                    ? 'Highlighted on page'
                    : activeCitation.excerpt
                      ? 'Supporting excerpt'
                      : 'Page reference'}
                </span>
              </div>

              {activeCitation.excerpt ? (
                <blockquote className="mt-2 rounded-md border border-[#e8c2b0]/80 bg-white p-2.5 text-xs leading-relaxed text-[#2c2925]">
                  &ldquo;{activeCitation.excerpt}&rdquo;
                </blockquote>
              ) : (
                <p className="mt-2 text-xs text-[#6f4430]">
                  Opened page {activeCitation.page_number}. No excerpt was saved
                  with this earlier citation.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  // Reusable session creation form used both inline on empty Research and via "+ New research session"
  const createSessionForm = (
    <form
      onSubmit={(e) => void handleCreateConversation(e)}
      className="mv-surface mv-enter w-full max-w-lg space-y-5 p-6 text-left"
    >
      <div>
        <h2 className="font-display text-lg font-semibold text-[#181715]">
          Start a research session
        </h2>
        <p className="mt-1 text-sm text-[#757067]">
          Give it a short name and pick the documents you want to ask about.
        </p>
      </div>

      <div>
        <label htmlFor="session-title" className="mv-label block">
          Session name
        </label>
        <input
          id="session-title"
          name="title"
          type="text"
          required
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="e.g. Literature review notes"
          className="mv-input mt-1.5"
        />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <span className="mv-label">Documents</span>
          <span className="font-mono text-[11px] text-[#757067]">
            {selectedDocIds.length} selected
          </span>
        </div>

        {documents.length === 0 ? (
          <div className="mt-2 rounded-lg border border-[#e8c2b0] bg-[#fdf0ea] p-4 text-sm text-[#6f4430]">
            <p>You don&apos;t have any ready PDFs yet. Upload one to get started.</p>
            {onGoToLibrary && (
              <button
                type="button"
                onClick={onGoToLibrary}
                className="mv-btn-secondary mt-3 text-xs"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Go to Library</span>
              </button>
            )}
          </div>
        ) : (
          <ul className="mt-2 max-h-52 space-y-1.5 overflow-y-auto rounded-lg border border-[#e5e1d8] bg-[#f9f8f5] p-2">
            {documents.map((doc) => {
              const checked = selectedDocIds.includes(doc.id);
              return (
                <li key={doc.id}>
                  <label
                    className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition ${
                      checked
                        ? 'border-[#bdd4cb] bg-white font-medium text-[#181715]'
                        : 'border-transparent text-[#4e4a43] hover:bg-white/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDocument(doc.id)}
                      className="h-4 w-4 rounded border-[#d3cdc0] text-[#1d4a3d] focus:ring-[#1d4a3d]"
                    />
                    <FileText className="h-4 w-4 shrink-0 text-[#1d4a3d]" />
                    <span className="truncate">{doc.original_filename}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-2.5 pt-1">
        <button
          type="submit"
          disabled={creating || documents.length === 0}
          className="mv-btn-primary"
        >
          {creating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Starting…</span>
            </>
          ) : (
            <>
              <span>Start session</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
        {activeConversation && (
          <button
            type="button"
            onClick={() => setShowCreateForm(false)}
            className="mv-btn-secondary"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div className="flex h-full min-h-[calc(100vh-3.5rem)] flex-col lg:min-h-screen">
      {/* Slim Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e1d8] bg-[#f9f8f5] px-5 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-lg font-semibold text-[#181715]">
            {activeConversation && !showCreateForm
              ? activeConversation.title
              : 'Research'}
          </h1>
          {activeConversation && !showCreateForm && (
            <span className="hidden rounded-full bg-[#eaf2ef] px-2 py-0.5 text-[11px] font-medium text-[#1d4a3d] sm:inline-flex">
              {activeConversation.documents.length}{' '}
              {activeConversation.documents.length === 1 ? 'document' : 'documents'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activeConversation && (
            <button
              type="button"
              onClick={() => setSourceDrawerOpen(true)}
              className="mv-btn-secondary mv-studio-drawer-only"
            >
              <BookOpen className="h-4 w-4" />
              <span>Sources</span>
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
            <span>New research session</span>
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border-b border-rose-200 bg-rose-50 px-6 py-2.5 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3-pane Research Studio */}
      <div className="mv-studio-grid flex-1">
        {/* Left rail: Conversations */}
        <aside className="flex flex-col border-b border-[#e5e1d8] bg-[#f9f8f5] lg:max-h-[calc(100vh-3.75rem)] lg:border-b-0 lg:border-r">
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#e5e1d8] px-4">
            <h2 className="text-xs font-semibold text-[#4e4a43]">
              Conversations
            </h2>
            <span className="font-mono text-[11px] text-[#757067]">
              {conversations.length}
            </span>
          </div>

          <div className="mv-scroll flex-1 overflow-y-auto p-2.5">
            {loadingList ? (
              <div className="space-y-2 p-1">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#efece5]"
                  />
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <MessageSquare className="mx-auto h-5 w-5 text-[#938d82]" />
                <p className="mt-2 text-xs text-[#757067]">
                  Your research conversations will appear here.
                </p>
              </div>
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
                        className={`w-full rounded-lg px-3 py-2 text-left transition ${
                          isActive
                            ? 'bg-white font-medium text-[#181715] shadow-xs ring-1 ring-[#e5e1d8]'
                            : 'text-[#4e4a43] hover:bg-[#efece5]'
                        }`}
                      >
                        <div className="truncate text-sm">{conv.title}</div>
                        <div className="mt-0.5 text-[11px] text-[#757067]">
                          {conv.documents.length}{' '}
                          {conv.documents.length === 1 ? 'document' : 'documents'}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Center pane: Q&A Workspace */}
        <section className="flex min-h-[540px] flex-col bg-white lg:max-h-[calc(100vh-3.75rem)]">
          {showCreateForm ? (
            <div className="flex flex-1 items-center justify-center overflow-y-auto bg-[#f9f8f5]/60 p-6">
              {createSessionForm}
            </div>
          ) : loadingConversation ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-[#757067]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1d4a3d]" />
              <span>Loading conversation…</span>
            </div>
          ) : !activeConversation ? (
            /* Purposeful, inviting empty Research screen (zero fake data) */
            <div className="mv-ambient-canvas flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
              <div className="mb-6 max-w-lg text-center">
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#181715] sm:text-3xl">
                  Ask questions across your PDFs
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#757067]">
                  Select documents, ask a question, and click any citation to
                  check the exact source page side by side.
                </p>
              </div>

              {createSessionForm}

              <div className="mt-8 grid w-full max-w-lg grid-cols-3 gap-3 text-center">
                {[
                  { icon: Upload, label: '1. Select PDFs' },
                  { icon: Sparkles, label: '2. Ask & get answer' },
                  { icon: Highlighter, label: '3. Verify citations' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className="rounded-lg border border-[#e5e1d8] bg-white/80 px-2.5 py-3"
                    >
                      <Icon className="mx-auto h-4 w-4 text-[#1d4a3d]" />
                      <div className="mt-1.5 text-[11px] font-medium text-[#4e4a43]">
                        {item.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* Attached documents strip */}
              <div className="flex flex-wrap items-center gap-2 border-b border-[#e5e1d8] bg-[#f9f8f5]/70 px-5 py-2.5">
                <span className="text-xs font-medium text-[#757067]">
                  Using:
                </span>
                {activeConversation.documents.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => openDocumentInSources(doc.id, 1)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      activeDocument?.id === doc.id
                        ? 'border-[#bdd4cb] bg-[#eaf2ef] text-[#1d4a3d]'
                        : 'border-[#e5e1d8] bg-white text-[#4e4a43] hover:border-[#bdd4cb]'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5 text-[#1d4a3d]" />
                    <span className="max-w-[170px] truncate">
                      {doc.original_filename}
                    </span>
                  </button>
                ))}
              </div>

              {/* Messages */}
              <div className="mv-scroll flex-1 overflow-y-auto px-5 py-6 sm:px-8">
                {activeConversation.messages.length === 0 ? (
                  <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center py-10 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#eaf2ef] text-[#1d4a3d]">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-semibold text-[#181715]">
                      Ready for your first question
                    </h3>
                    <p className="mt-1 text-sm text-[#757067]">
                      Type a question below. Answers will include clickable
                      citations linking back to the exact PDF page.
                    </p>
                  </div>
                ) : (
                  <div className="mx-auto max-w-[66ch] space-y-6">
                    {activeConversation.messages.map((msg) =>
                      msg.role === 'user' ? (
                        <div key={msg.id} className="mv-enter">
                          <div className="text-[11px] font-medium text-[#757067]">
                            You asked
                          </div>
                          <div className="mt-1 rounded-xl bg-[#f3f1eb] px-4 py-3 text-[15px] font-medium leading-snug text-[#181715]">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        <article
                          key={msg.id}
                          className="mv-enter rounded-xl border border-[#e5e1d8] bg-white p-5 shadow-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1d4a3d]">
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>Answer</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyAnswer(msg.id, msg.content)
                              }
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#757067] transition hover:bg-[#f3f1eb] hover:text-[#181715]"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[#1d4a3d]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>

                          <div className="mt-2.5 whitespace-pre-wrap text-[15px] leading-[1.68] text-[#282622]">
                            {msg.content}
                          </div>

                          {msg.citations.length > 0 && (
                            <div className="mt-4 border-t border-[#efece5] pt-3">
                              <div className="mb-2 text-[11px] font-medium text-[#757067]">
                                Sources — click to open PDF page
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {msg.citations.map((citation, index) => {
                                  const isFocused =
                                    activeCitation?.chunk_id ===
                                    citation.chunk_id;
                                  return (
                                    <button
                                      key={`${citation.chunk_id}-${index}`}
                                      type="button"
                                      onClick={() => selectCitation(citation)}
                                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition active:scale-[0.98] ${
                                        isFocused
                                          ? 'border-[#c2663d] bg-[#fdf0ea] font-medium text-[#9e4f2b]'
                                          : 'border-[#e5e1d8] bg-[#f9f8f5] text-[#4e4a43] hover:border-[#e8c2b0] hover:bg-[#fdf0ea]'
                                      }`}
                                    >
                                      <span className="font-mono text-[10px] font-semibold text-[#c2663d]">
                                        [{index + 1}]
                                      </span>
                                      <span className="max-w-[165px] truncate">
                                        {citation.original_filename}
                                      </span>
                                      <span className="font-mono text-[10px] text-[#757067]">
                                        p.{citation.page_number}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </article>
                      ),
                    )}

                    {sending && (
                      <div className="mv-enter flex items-center gap-2.5 rounded-xl border border-[#bdd4cb] bg-[#eaf2ef]/70 px-4 py-3 text-sm text-[#1d4a3d]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Searching your documents and writing an answer…</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Prominent Question Composer */}
              <form
                onSubmit={(e) => void handleAsk(e)}
                className="border-t border-[#e5e1d8] bg-[#f9f8f5] px-5 py-4"
              >
                <div className="mx-auto flex max-w-[66ch] items-center gap-2 rounded-xl border border-[#d3cdc0] bg-white px-3.5 py-1.5 shadow-xs transition focus-within:border-[#1d4a3d] focus-within:ring-2 focus-within:ring-[#1d4a3d]/12">
                  <input
                    id="research-question"
                    name="question"
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a question about these documents…"
                    disabled={sending}
                    aria-label="Ask a question"
                    className="flex-1 bg-transparent py-1.5 text-sm text-[#181715] placeholder:text-[#938d82] focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={sending || !question.trim()}
                    aria-label="Send question"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1d4a3d] text-white transition hover:bg-[#15382e] active:scale-95 disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </section>

        {/* Right rail: Sources (inline on 1400px+, drawer below) */}
        <aside className="mv-studio-explorer flex-col overflow-hidden border-l border-[#e5e1d8] lg:max-h-[calc(100vh-3.75rem)]">
          {sourcesContent}
        </aside>
      </div>

      {/* Smooth slide-over Sources drawer (< 1400px) */}
      {sourceDrawerOpen && (
        <div className="fixed inset-0 z-50 min-[1400px]:hidden">
          <div
            className="mv-backdrop-enter fixed inset-0 bg-[#181715]/35 backdrop-blur-[1px]"
            onClick={() => setSourceDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="mv-drawer-enter fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-[#e5e1d8] bg-white shadow-2xl">
            {sourcesContent}
          </aside>
        </div>
      )}
    </div>
  );
}
