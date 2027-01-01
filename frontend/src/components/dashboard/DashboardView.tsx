import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  HardDrive,
  MessageSquareText,
  Plus,
  Upload,
} from 'lucide-react';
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
  const greetingName = user.email.split('@')[0] || 'Researcher';

  const recentDocuments = documents.slice(0, 5);
  const recentConversations = conversations.slice(0, 5);

  const stats = [
    {
      label: 'Total Documents',
      value: loading ? '—' : String(documents.length),
      hint: `${indexedCount} ready for search`,
      icon: FileText,
    },
    {
      label: 'Indexed & Ready',
      value: loading ? '—' : String(indexedCount),
      hint:
        documents.length > 0
          ? `${documents.length - indexedCount} pending or failed`
          : 'Upload a PDF to index',
      icon: CheckCircle2,
    },
    {
      label: 'Research Threads',
      value: loading ? '—' : String(conversations.length),
      hint: 'Multi-document conversations',
      icon: MessageSquareText,
    },
    {
      label: 'Library Size',
      value: loading ? '—' : formatFileSize(totalBytes),
      hint: 'Stored PDF corpus',
      icon: HardDrive,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e4e4e0] pb-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Workspace Overview
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            Welcome back, {greetingName}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-500">
            Organize your research library, verify source documents, and run
            grounded Q&amp;A across PDFs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToDocuments}
            className="mv-btn-secondary"
          >
            <Upload className="h-4 w-4" />
            <span>Upload PDF</span>
          </button>
          <button
            type="button"
            onClick={onStartResearch}
            className="mv-btn-primary"
          >
            <Plus className="h-4 w-4" />
            <span>Start Research</span>
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Real API-derived metrics */}
      <section
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Workspace metrics"
      >
        {stats.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="mv-card p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-500">
                  {item.label}
                </span>
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#f3f3f0] text-zinc-500">
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                </div>
              </div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900">
                {item.value}
              </div>
              <p className="mt-1 text-xs text-zinc-500">{item.hint}</p>
            </div>
          );
        })}
      </section>

      {/* Recent lists */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Documents */}
        <section className="mv-card flex flex-col p-6">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4e4e0] pb-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Recent Documents
              </h2>
              <p className="text-xs text-zinc-500">
                Latest PDFs added to your vault
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToDocuments}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[#3730a3] transition hover:text-[#312e81]"
            >
              View library
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 flex-1">
            {loading ? (
              <div className="space-y-3 py-2">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#f3f3f0]"
                  />
                ))}
              </div>
            ) : recentDocuments.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No documents yet"
                description="Upload your first PDF paper or report to begin building your searchable library."
                action={
                  <button
                    type="button"
                    onClick={onGoToDocuments}
                    className="mv-btn-secondary"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload PDF</span>
                  </button>
                }
              />
            ) : (
              <ul className="divide-y divide-[#ecece7]">
                {recentDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e4e4e0] bg-[#f8f8f6] text-[#3730a3]">
                        <FileText className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-900">
                          {doc.original_filename}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {formatFileSize(doc.file_size)} ·{' '}
                          {formatDate(doc.created_at)}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <StatusBadge status={doc.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Recent Research Threads */}
        <section className="mv-card flex flex-col p-6">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4e4e0] pb-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Recent Research Threads
              </h2>
              <p className="text-xs text-zinc-500">
                Resume grounded Q&amp;A across selected documents
              </p>
            </div>
            <button
              type="button"
              onClick={onStartResearch}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[#3730a3] transition hover:text-[#312e81]"
            >
              Open studio
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 flex-1">
            {loading ? (
              <div className="space-y-3 py-2">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#f3f3f0]"
                  />
                ))}
              </div>
            ) : recentConversations.length === 0 ? (
              <EmptyState
                icon={MessageSquareText}
                title="No research threads yet"
                description="Select one or more indexed PDFs in Research Studio to ask cited questions."
                action={
                  <button
                    type="button"
                    onClick={onStartResearch}
                    className="mv-btn-primary"
                  >
                    <Plus className="h-4 w-4" />
                    <span>New thread</span>
                  </button>
                }
              />
            ) : (
              <ul className="divide-y divide-[#ecece7]">
                {recentConversations.map((conv) => (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(conv.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg py-3 text-left transition hover:bg-[#f8f8f6] px-2 -mx-2"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e4e4e0] bg-[#f8f8f6] text-zinc-600">
                          <MessageSquareText
                            className="h-4 w-4"
                            strokeWidth={1.75}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-zinc-900">
                            {conv.title}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {conv.documents.length}{' '}
                            {conv.documents.length === 1 ? 'source' : 'sources'}{' '}
                            · {formatDate(conv.updated_at)}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" />
                    </button>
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
