import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, BookMarked, FolderOpen, Plus, Upload } from 'lucide-react';
import type { AuthUser } from '../../api/auth';
import { listConversations, type ConversationSummary } from '../../api/conversations';
import { listDocuments, type DocumentItem } from '../../api/documents';
import { formatDate, formatFileSize } from '../../utils/format';
import { EmptyState } from '../ui/EmptyState';
import { StatusBadge } from '../ui/StatusBadge';

interface DashboardViewProps {
  user: AuthUser;
  onGoToDocuments: () => void;
  onStartResearch: () => void;
  onOpenConversation: (conversationId: string) => void;
}

export function DashboardView({
  user,
  onGoToDocuments,
  onStartResearch,
  onOpenConversation,
}: DashboardViewProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([listDocuments(), listConversations()])
      .then(([docs, convs]) => {
        if (!active) return;
        setDocuments(docs);
        setConversations(convs);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load workspace overview.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const indexedCount = documents.filter((d) => d.status === 'completed').length;
  const totalBytes = documents.reduce((acc, doc) => acc + doc.file_size, 0);
  const name = user.email.split('@')[0] || 'Researcher';

  const recentDocuments = documents.slice(0, 6);
  const recentConversations = conversations.slice(0, 5);

  return (
    <div className="space-y-12">
      {/* Editorial masthead */}
      <header className="border-b border-[#161513] pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="mv-kicker">MindVault · Reading Room</span>
          <span className="font-mono text-[11px] text-[#767066]">
            {loading
              ? 'LOADING CORPUS…'
              : `${documents.length} VOLUMES  ·  ${indexedCount} INDEXED  ·  ${conversations.length} THREADS  ·  ${formatFileSize(totalBytes)}`}
          </span>
        </div>

        <div className="mt-6 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <h1 className="max-w-2xl font-editorial text-4xl font-normal leading-[1.08] tracking-[-0.025em] text-[#161513] sm:text-5xl">
            Good to see you,{' '}
            <em className="italic text-[#1e3f35]">{name}</em>.
          </h1>

          <div className="flex shrink-0 flex-nowrap items-center gap-2.5">
            <button
              type="button"
              onClick={onGoToDocuments}
              className="mv-btn-secondary whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Add PDF</span>
            </button>
            <button
              type="button"
              onClick={onStartResearch}
              className="mv-btn-primary whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Investigation</span>
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="border-l-2 border-[#9b2c2c] bg-[#f9ecec] px-4 py-3 text-sm text-[#7f1d1d]"
        >
          {error}
        </div>
      )}

      {/* Asymmetric two-column editorial spread */}
      <div className="grid gap-12 lg:grid-cols-12">
        {/* Primary left column: Continue Researching */}
        <section className="lg:col-span-7">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#ddd7ca] pb-3">
            <h2 className="font-editorial text-2xl font-normal text-[#161513]">
              Continue researching
            </h2>
            <button
              type="button"
              onClick={onStartResearch}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#1e3f35] transition hover:underline"
            >
              Research Desk
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div className="mt-2">
            {loading ? (
              <div className="space-y-4 py-6">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse border-b border-[#ece8dc] bg-[#efece3]/60"
                  />
                ))}
              </div>
            ) : recentConversations.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  icon={BookMarked}
                  title="No active investigations"
                  description="Select one or more indexed PDFs to open a structured research thread with page-level citations."
                  action={
                    <button
                      type="button"
                      onClick={onStartResearch}
                      className="mv-btn-primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Open Research Desk</span>
                    </button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-[#ddd7ca]">
                {recentConversations.map((conv, idx) => (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(conv.id)}
                      className="group flex w-full items-start justify-between gap-5 py-5 text-left transition hover:bg-[#efece3]/55 px-2 -mx-2"
                    >
                      <div className="flex min-w-0 items-start gap-4">
                        <span className="mt-1 font-mono text-[11px] text-[#a65e3a]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <div className="font-editorial text-xl font-normal leading-snug text-[#161513] group-hover:text-[#1e3f35]">
                            {conv.title}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-[#767066]">
                            <span>
                              {conv.documents.length}{' '}
                              {conv.documents.length === 1 ? 'source' : 'sources'}
                            </span>
                            <span>·</span>
                            <span>Updated {formatDate(conv.updated_at)}</span>
                          </div>
                        </div>
                      </div>
                      <ArrowUpRight className="mt-1.5 h-4 w-4 shrink-0 text-[#9f9686] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#1e3f35]" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Secondary right column: Recent Archive Shelf */}
        <section className="lg:col-span-5">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#ddd7ca] pb-3">
            <h2 className="font-editorial text-2xl font-normal text-[#161513]">
              Recent volumes
            </h2>
            <button
              type="button"
              onClick={onGoToDocuments}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[#1e3f35] transition hover:underline"
            >
              Full Archive
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div className="mt-4">
            {loading ? (
              <div className="grid grid-cols-2 gap-3">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-32 animate-pulse border border-[#ddd7ca] bg-[#efece3]/60"
                  />
                ))}
              </div>
            ) : recentDocuments.length === 0 ? (
              <EmptyState
                icon={FolderOpen}
                title="Archive is empty"
                description="Upload research papers, technical manuals, or reports to index them for grounded inquiry."
                action={
                  <button
                    type="button"
                    onClick={onGoToDocuments}
                    className="mv-btn-secondary"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload PDF</span>
                  </button>
                }
              />
            ) : (
              <ul className="space-y-3">
                {recentDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="mv-folio group relative flex flex-col justify-between p-4 pl-5 transition hover:border-[#1e3f35]/50"
                  >
                    <span
                      className="absolute inset-y-0 left-0 w-[3px] bg-[#1e3f35]/80"
                      aria-hidden="true"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[10px] tracking-[0.08em] uppercase text-[#767066]">
                        PDF · {formatFileSize(doc.file_size)}
                      </span>
                      <StatusBadge status={doc.status} />
                    </div>
                    <div
                      className="mt-2 truncate font-editorial text-[17px] leading-snug text-[#161513]"
                      title={doc.original_filename}
                    >
                      {doc.original_filename.replace(/\.pdf$/i, '')}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[#9f9686]">
                      Added {formatDate(doc.created_at)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
