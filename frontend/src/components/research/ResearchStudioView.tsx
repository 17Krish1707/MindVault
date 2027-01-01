import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  BookMarked,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Highlighter,
  Plus,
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
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Evidence Desk state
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

  const handleCopyNote = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
    } catch {
      // Ignore clipboard failures in restricted contexts.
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
                  : 'Unable to open investigation.',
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
            : 'Unable to load Research Desk data.',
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
        err instanceof Error ? err.message : 'Unable to open investigation.',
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
      setError('Enter an investigation title and select at least one indexed PDF.');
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
        err instanceof Error ? err.message : 'Could not create investigation.',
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
        err instanceof Error ? err.message : 'Failed to generate research note.',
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

  const explorerContent = (
    <div className="flex h-full min-h-0 flex-col bg-[#fffdf8]">
      {/* Evidence Desk header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#ddd7ca] bg-[#efece3] px-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-3.5 w-3.5 text-[#1e3f35]" strokeWidth={1.8} />
          <h2 className="mv-kicker text-[#161513]">Evidence Desk</h2>
        </div>

        <div className="flex items-center gap-1.5">
          {conversationCitations.length > 1 && (
            <div className="flex items-center gap-0.5 border border-[#c4bba8] bg-[#fffdf8] px-1 py-0.5">
              <button
                type="button"
                onClick={() => navigateCitation(-1)}
                aria-label="Previous citation"
                className="p-0.5 text-[#5c584f] hover:text-[#161513]"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="px-1 font-mono text-[10px] text-[#4a463f]">
                {activeCitationIndex >= 0
                  ? `${activeCitationIndex + 1}/${conversationCitations.length}`
                  : `0/${conversationCitations.length}`}
              </span>
              <button
                type="button"
                onClick={() => navigateCitation(1)}
                aria-label="Next citation"
                className="p-0.5 text-[#5c584f] hover:text-[#161513]"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setMobileSourceOpen(false)}
            aria-label="Close Evidence Desk"
            className="mv-studio-drawer-only rounded-[2px] p-1 text-[#767066] hover:bg-[#e1dbd0] hover:text-[#161513]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!activeConversation ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center font-editorial text-base italic text-[#767066]">
          Select an investigation to inspect source pages and cited excerpts.
        </div>
      ) : (
        <>
          {/* Source volume switcher */}
          <div className="border-b border-[#ddd7ca] bg-[#f6f3ec] px-3 py-2">
            <label htmlFor="source-doc-select" className="sr-only">
              Select source volume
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

          {/* Specimen PDF reader */}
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
              <div className="p-6 text-center text-xs text-[#767066]">
                No source volumes attached.
              </div>
            )}
          </div>

          {/* Verbatim Pull-Quote Evidence Panel */}
          {activeCitation && (
            <div className="mv-scroll max-h-48 overflow-y-auto border-t border-[#a65e3a]/35 bg-[#f8ede6] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#a65e3a]">
                  <Highlighter className="h-3 w-3" />
                  <span>Folio p. {activeCitation.page_number}</span>
                </div>
                <span className="font-mono text-[10px] text-[#76503b]">
                  {highlightStatus === 'highlighted'
                    ? 'HIGHLIGHTED ON PAGE'
                    : activeCitation.excerpt
                      ? 'EXCERPT BELOW'
                      : 'PAGE REFERENCE'}
                </span>
              </div>

              {activeCitation.excerpt ? (
                <blockquote className="mt-2.5 border-l-2 border-[#a65e3a] pl-3 font-editorial text-[14px] italic leading-relaxed text-[#2c2622]">
                  &ldquo;{activeCitation.excerpt}&rdquo;
                </blockquote>
              ) : (
                <p className="mt-2 text-xs text-[#5c4a3f]">
                  Navigated to page {activeCitation.page_number} (no saved
                  excerpt for this earlier citation).
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-[calc(100vh-3.5rem)] flex-col lg:min-h-screen">
      {/* Slim Desk Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ddd7ca] bg-[#f6f3ec] px-5 py-3.5 sm:px-7">
        <div className="flex items-baseline gap-3">
          <span className="mv-kicker">03 · Research Desk</span>
          <h1 className="font-editorial text-xl font-normal text-[#161513] sm:text-2xl">
            {activeConversation && !showCreateForm
              ? activeConversation.title
              : 'Investigations'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {activeConversation && (
            <button
              type="button"
              onClick={() => setMobileSourceOpen(true)}
              className="mv-btn-secondary mv-studio-drawer-only"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Evidence ({activeConversation.documents.length})</span>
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
            <Plus className="h-3.5 w-3.5" />
            <span>New Thread</span>
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border-b border-[#9b2c2c]/30 bg-[#f9ecec] px-6 py-2.5 text-sm text-[#7f1d1d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Ruled 3-column Research Desk */}
      <div className="mv-studio-grid flex-1 !gap-0">
        {/* Left rail: Thread Index */}
        <aside className="flex flex-col border-b border-[#ddd7ca] bg-[#f6f3ec] lg:border-b-0 lg:border-r lg:max-h-[calc(100vh-3.75rem)]">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#ddd7ca] px-4">
            <h2 className="mv-kicker">Threads</h2>
            <span className="font-mono text-[10px] text-[#767066]">
              {String(conversations.length).padStart(2, '0')}
            </span>
          </div>

          <div className="mv-scroll flex-1 overflow-y-auto p-2.5">
            {loadingList ? (
              <div className="space-y-2 p-1">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse bg-[#efece3]"
                  />
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <p className="px-2 py-8 text-center font-editorial text-sm italic text-[#767066]">
                No threads yet.
              </p>
            ) : (
              <ul className="divide-y divide-[#e8e3d6]">
                {conversations.map((conv) => {
                  const isActive =
                    !showCreateForm && activeConversation?.id === conv.id;
                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => void handleSelectConversation(conv.id)}
                        className={`relative w-full px-3 py-3 text-left transition ${
                          isActive
                            ? 'bg-[#fffdf8] text-[#161513]'
                            : 'text-[#5c584f] hover:bg-[#efece3]/70 hover:text-[#161513]'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="absolute inset-y-0 left-0 w-[2px] bg-[#a65e3a]"
                            aria-hidden="true"
                          />
                        )}
                        <div className="truncate font-editorial text-[15px] leading-snug">
                          {conv.title}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#9f9686]">
                          {conv.documents.length}{' '}
                          {conv.documents.length === 1 ? 'volume' : 'volumes'}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Center pane: Editorial Reading & Inquiry Sheet */}
        <section className="flex min-h-[540px] flex-col bg-[#fffdf8] lg:max-h-[calc(100vh-3.75rem)]">
          {showCreateForm ? (
            <form
              onSubmit={(e) => void handleCreateConversation(e)}
              className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 overflow-y-auto px-6 py-10"
            >
              <div className="border-b border-[#161513] pb-4">
                <span className="mv-kicker">New Investigation</span>
                <h2 className="mt-2 font-editorial text-3xl font-normal text-[#161513]">
                  Define your inquiry scope
                </h2>
                <p className="mt-1.5 text-sm text-[#5c584f]">
                  Name this thread and bind the indexed PDF volumes MindVault
                  should search.
                </p>
              </div>

              <div>
                <label htmlFor="thread-title" className="mv-kicker block text-[#4a463f]">
                  Thread title
                </label>
                <input
                  id="thread-title"
                  name="title"
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Attention mechanisms in long-context models"
                  className="mv-input mt-2"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="mv-kicker text-[#4a463f]">
                    Bound source volumes
                  </span>
                  <span className="font-mono text-[10px] text-[#767066]">
                    {selectedDocIds.length} SELECTED
                  </span>
                </div>

                {documents.length === 0 ? (
                  <p className="mt-3 border-l-2 border-[#a65e3a] bg-[#f8ede6] px-4 py-3 text-xs text-[#6e3f27]">
                    No indexed volumes are in your archive yet. Upload a PDF
                    first from the Archive view.
                  </p>
                ) : (
                  <ul className="mt-3 max-h-60 divide-y divide-[#e8e3d6] overflow-y-auto border-t border-b border-[#ddd7ca]">
                    {documents.map((doc) => {
                      const checked = selectedDocIds.includes(doc.id);
                      return (
                        <li key={doc.id}>
                          <label
                            className={`flex cursor-pointer items-center gap-3 px-2 py-2.5 text-sm transition ${
                              checked
                                ? 'bg-[#e8efec]/60 text-[#161513]'
                                : 'text-[#4a463f] hover:bg-[#f6f3ec]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDocument(doc.id)}
                              className="h-3.5 w-3.5 rounded-[2px] border-[#c4bba8] text-[#1e3f35] focus:ring-[#1e3f35]"
                            />
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#1e3f35]" />
                            <span className="truncate font-editorial text-[15px]">
                              {doc.original_filename}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="submit"
                  disabled={creating || documents.length === 0}
                  className="mv-btn-primary"
                >
                  {creating ? 'Opening thread…' : 'Open Investigation'}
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
            <div className="my-auto p-8 text-center font-editorial text-base italic text-[#767066]">
              Opening research sheet…
            </div>
          ) : !activeConversation ? (
            <div className="mx-auto my-auto w-full max-w-md px-6 py-12">
              <EmptyState
                icon={BookMarked}
                title="Research Desk"
                description="Choose an existing investigation in Threads, or open a new sheet bound to your indexed PDF volumes."
                action={
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="mv-btn-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New Thread</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
              {/* Active corpus bar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-[#e8e3d6] bg-[#faf7f0] px-6 py-2.5">
                <span className="mv-kicker mr-1">Corpus</span>
                {activeConversation.documents.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => openDocumentInExplorer(doc.id, 1)}
                    className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] transition ${
                      activeDocument?.id === doc.id
                        ? 'border-[#1e3f35] bg-[#e8efec] text-[#152e27]'
                        : 'border-[#ddd7ca] bg-[#fffdf8] text-[#5c584f] hover:border-[#1e3f35]/50'
                    }`}
                  >
                    <FileText className="h-2.5 w-2.5" />
                    <span className="max-w-[160px] truncate">
                      {doc.original_filename}
                    </span>
                  </button>
                ))}
              </div>

              {/* Editorial Research Sheet */}
              <div className="mv-scroll flex-1 overflow-y-auto px-6 py-8 sm:px-9">
                {activeConversation.messages.length === 0 ? (
                  <div className="mx-auto max-w-lg py-10">
                    <EmptyState
                      icon={BookMarked}
                      title="Blank research sheet"
                      description="Pose a focused question below. MindVault will gather relevant passages and draft a cited research note."
                    />
                  </div>
                ) : (
                  <div className="mx-auto max-w-[66ch] space-y-10">
                    {activeConversation.messages.map((msg) =>
                      msg.role === 'user' ? (
                        <div key={msg.id} className="border-t border-[#161513] pt-4">
                          <div className="mv-kicker text-[#a65e3a]">
                            Research Inquiry
                          </div>
                          <h3 className="mt-2 font-editorial text-[24px] font-normal leading-snug tracking-[-0.015em] text-[#161513]">
                            {msg.content}
                          </h3>
                        </div>
                      ) : (
                        <article
                          key={msg.id}
                          className="border-l-2 border-[#1e3f35] pl-5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="mv-kicker text-[#1e3f35]">
                              Grounded Note
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyNote(msg.id, msg.content)
                              }
                              className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[#767066] transition hover:text-[#161513]"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[#1e3f35]" />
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

                          <div className="mt-3 whitespace-pre-wrap text-[15px] leading-[1.72] text-[#262420]">
                            {msg.content}
                          </div>

                          {msg.citations.length > 0 && (
                            <footer className="mt-5 border-t border-[#e8e3d6] pt-3">
                              <div className="mv-kicker mb-2">
                                Referenced Sources
                              </div>
                              <ol className="flex flex-wrap gap-2">
                                {msg.citations.map((citation, index) => {
                                  const isFocused =
                                    activeCitation?.chunk_id ===
                                    citation.chunk_id;
                                  return (
                                    <li key={`${citation.chunk_id}-${index}`}>
                                      <button
                                        type="button"
                                        onClick={() => selectCitation(citation)}
                                        className={`inline-flex items-center gap-1.5 border px-2 py-1 text-[11px] transition ${
                                          isFocused
                                            ? 'border-[#a65e3a] bg-[#f8ede6] text-[#5e311a]'
                                            : 'border-[#ddd7ca] bg-[#f6f3ec] text-[#4a463f] hover:border-[#a65e3a]/60 hover:bg-[#f8ede6]/70'
                                        }`}
                                      >
                                        <span className="font-mono text-[10px] font-medium text-[#a65e3a]">
                                          [{index + 1}]
                                        </span>
                                        <span className="max-w-[165px] truncate font-medium">
                                          {citation.original_filename}
                                        </span>
                                        <span className="font-mono text-[10px] text-[#767066]">
                                          p.{citation.page_number}
                                        </span>
                                      </button>
                                    </li>
                                  );
                                })}
                              </ol>
                            </footer>
                          )}
                        </article>
                      ),
                    )}

                    {sending && (
                      <div className="border-l-2 border-[#a65e3a] pl-5 font-editorial text-base italic text-[#767066]">
                        Consulting source volumes and drafting research note…
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Ruled Inquiry Composer */}
              <form
                onSubmit={(e) => void handleAsk(e)}
                className="border-t border-[#ddd7ca] bg-[#f6f3ec] px-6 py-4"
              >
                <div className="mx-auto flex max-w-[66ch] items-center gap-2 border border-[#c4bba8] bg-[#fffdf8] px-3 py-1.5 focus-within:border-[#1e3f35]">
                  <input
                    id="research-question"
                    name="question"
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Draft a research inquiry across the attached volumes…"
                    disabled={sending}
                    aria-label="Research inquiry"
                    className="flex-1 bg-transparent py-1.5 text-sm text-[#161513] placeholder:text-[#9f9686] focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={sending || !question.trim()}
                    aria-label="Submit inquiry"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] bg-[#1e3f35] text-[#f6f3ec] transition hover:bg-[#152e27] disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </section>

        {/* Right rail: Evidence Desk (inline 440px on 1400px+, slide-over drawer below) */}
        <aside className="mv-studio-explorer flex-col overflow-hidden border-l border-[#ddd7ca] lg:max-h-[calc(100vh-3.75rem)]">
          {explorerContent}
        </aside>
      </div>

      {/* Slide-over Evidence Desk drawer for laptop / tablet / mobile (< 1400px) */}
      {mobileSourceOpen && (
        <div className="fixed inset-0 z-50 min-[1400px]:hidden">
          <div
            className="fixed inset-0 bg-[#161513]/40"
            onClick={() => setMobileSourceOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-[#ddd7ca] bg-[#fffdf8] shadow-2xl">
            {explorerContent}
          </aside>
        </div>
      )}
    </div>
  );
}
