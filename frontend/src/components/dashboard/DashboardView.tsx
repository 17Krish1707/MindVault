import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileText,
  MessageSquare,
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
            : 'Unable to load your workspace.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const readyCount = documents.filter((d) => d.status === 'completed').length;
  const totalBytes = documents.reduce((acc, doc) => acc + doc.file_size, 0);
  const name = user.email.split('@')[0]?.replace(/[._-]+/g, ' ') || 'there';

  const recentDocuments = documents.slice(0, 5);
  const recentConversations = conversations.slice(0, 5);

  const hasUploaded = documents.length > 0;
  const hasReady = readyCount > 0;
  const hasConversation = conversations.length > 0;
  const isNewWorkspace = !loading && !hasUploaded && !hasConversation;

  const steps = [
    {
      label: 'Upload PDFs',
      hint: hasUploaded
        ? `${documents.length} ${documents.length === 1 ? 'document' : 'documents'} added`
        : 'Add your first file',
      done: hasUploaded,
      onClick: onGoToDocuments,
    },
    {
      label: 'Wait until ready',
      hint: hasReady ? `${readyCount} ready to search` : 'Documents process automatically',
      done: hasReady,
      onClick: onGoToDocuments,
    },
    {
      label: 'Ask & verify',
      hint: hasConversation
        ? `${conversations.length} ${conversations.length === 1 ? 'conversation' : 'conversations'}`
        : 'Get answers with page citations',
      done: hasConversation,
      onClick: onStartResearch,
    },
  ];

  return (
    <div className="mv-enter space-y-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em] text-[#181715]">
            {isNewWorkspace ? 'Welcome, ' : 'Welcome back, '}
            <span className="capitalize">{name}</span>
          </h1>
          <p className="mt-1.5 text-sm text-[#757067]">
            {loading
              ? 'Loading your documents and conversations…'
              : `${documents.length} ${documents.length === 1 ? 'document' : 'documents'} in your library · ${readyCount} ready · ${formatFileSize(totalBytes)}`}
          </p>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToDocuments}
            className="mv-btn-secondary whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            <span>Upload PDF</span>
          </button>
          <button
            type="button"
            onClick={onStartResearch}
            className="mv-btn-primary whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New research session</span>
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

      {/* Subtle 3-step workflow strip powered by real state */}
      <section
        className="mv-surface grid divide-y divide-[#e5e1d8] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        aria-label="Research workflow"
      >
        {steps.map((step, index) => (
          <button
            key={step.label}
            type="button"
            onClick={step.onClick}
            className="group flex items-start gap-3 p-4 text-left transition hover:bg-[#f9f8f5]"
          >
            <div
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition ${
                step.done
                  ? 'bg-[#1d4a3d] text-white'
                  : 'border border-[#d3cdc0] bg-[#f9f8f5] text-[#757067] group-hover:border-[#1d4a3d] group-hover:text-[#1d4a3d]'
              }`}
            >
              {step.done ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#181715]">
                {step.label}
              </div>
              <div className="mt-0.5 text-xs text-[#757067]">{step.hint}</div>
            </div>
          </button>
        ))}
      </section>

      {/* Main workspace split */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Documents */}
        <section className="mv-surface flex flex-col p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-3 border-b border-[#e5e1d8] pb-3.5">
            <h2 className="font-display text-base font-semibold text-[#181715]">
              Recent documents
            </h2>
            <button
              type="button"
              onClick={onGoToDocuments}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[#1d4a3d] transition hover:underline"
            >
              View library
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 flex-1">
            {loading ? (
              <div className="space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#f3f1eb]"
                  />
                ))}
              </div>
            ) : recentDocuments.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No documents yet"
                description="Upload a PDF to start asking questions and getting answers backed by source pages."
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
              <ul className="divide-y divide-[#efece5]">
                {recentDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#eaf2ef] text-[#1d4a3d]">
                        <FileText className="h-4 w-4" strokeWidth={1.8} />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-[#181715]">
                          {doc.original_filename}
                        </div>
                        <div className="text-xs text-[#757067]">
                          {formatFileSize(doc.file_size)} ·{' '}
                          {formatDate(doc.created_at)}
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={doc.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Recent Conversations */}
        <section className="mv-surface flex flex-col p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-3 border-b border-[#e5e1d8] pb-3.5">
            <h2 className="font-display text-base font-semibold text-[#181715]">
              Recent conversations
            </h2>
            <button
              type="button"
              onClick={onStartResearch}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[#1d4a3d] transition hover:underline"
            >
              Open research
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 flex-1">
            {loading ? (
              <div className="space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[#f3f1eb]"
                  />
                ))}
              </div>
            ) : recentConversations.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No conversations yet"
                description="Start a research session with your ready documents to ask questions and inspect citations."
                action={
                  <button
                    type="button"
                    onClick={onStartResearch}
                    className="mv-btn-primary"
                  >
                    <Plus className="h-4 w-4" />
                    <span>New research session</span>
                  </button>
                }
              />
            ) : (
              <ul className="divide-y divide-[#efece5]">
                {recentConversations.map((conv) => (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(conv.id)}
                      className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-3 text-left transition hover:bg-[#f6f4ef]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#fdf0ea] text-[#c2663d]">
                          <MessageSquare className="h-4 w-4" strokeWidth={1.8} />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-[#181715]">
                            {conv.title}
                          </div>
                          <div className="text-xs text-[#757067]">
                            {conv.documents.length}{' '}
                            {conv.documents.length === 1 ? 'document' : 'documents'} ·{' '}
                            {formatDate(conv.updated_at)}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#938d82]" />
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
