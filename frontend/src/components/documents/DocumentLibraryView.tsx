import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  RotateCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteDocument,
  listDocuments,
  retryDocument,
  uploadDocument,
  type DocumentItem,
  type DocumentStatus,
} from '../../api/documents';
import { formatDate, formatFileSize } from '../../utils/format';
import { EmptyState } from '../ui/EmptyState';
import { StatusBadge } from '../ui/StatusBadge';

type ViewMode = 'grid' | 'list';
type FilterStatus = 'all' | DocumentStatus;

interface DocumentLibraryViewProps {
  onStartResearchWithDocs: (documentIds: string[]) => void;
}

const FILTERS: Array<{ value: FilterStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'completed', label: 'Ready' },
  { value: 'processing', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
];

export function DocumentLibraryView({
  onStartResearchWithDocs,
}: DocumentLibraryViewProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    listDocuments()
      .then((items) => {
        if (active) setDocuments(items);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Could not load documents.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const hasActiveProcessing = documents.some(
    (doc) => doc.status === 'pending' || doc.status === 'processing',
  );
  const processingCount = documents.filter(
    (doc) => doc.status === 'pending' || doc.status === 'processing',
  ).length;

  // Poll gently only while documents are pending or processing in the background.
  useEffect(() => {
    if (!hasActiveProcessing) return;

    let active = true;
    const timer = window.setInterval(() => {
      listDocuments()
        .then((items) => {
          if (active) setDocuments(items);
        })
        .catch(() => {
          // Keep current state; next poll will retry quietly.
        });
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasActiveProcessing]);

  const handleRetry = async (doc: DocumentItem) => {
    setError(null);
    setRetryingId(doc.id);
    try {
      const updated = await retryDocument(doc.id);
      setDocuments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not retry processing.',
      );
    } finally {
      setRetryingId(null);
    }
  };

  const filteredDocuments = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((doc) => {
      if (filter !== 'all' && doc.status !== filter) return false;
      if (q && !doc.original_filename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [documents, filter, query]);

  const uploading = uploadingName !== null;

  const handleUploadFile = async (file: File) => {
    setError(null);
    setUploadingName(file.name);
    try {
      const created = await uploadDocument(file);
      setDocuments((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingName(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleUploadFile(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && !uploading) {
      void handleUploadFile(file);
    }
  };

  const handleDelete = async (doc: DocumentItem) => {
    const confirmed = window.confirm(
      `Delete "${doc.original_filename}"? This removes the PDF and all extracted text.`,
    );
    if (!confirmed) return;

    setError(null);
    setDeletingId(doc.id);
    try {
      await deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setSelectedIds((prev) => prev.filter((id) => id !== doc.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  const toggleSelect = (doc: DocumentItem) => {
    setSelectedIds((prev) =>
      prev.includes(doc.id)
        ? prev.filter((id) => id !== doc.id)
        : [...prev, doc.id],
    );
  };

  const selectedReadyIds = selectedIds.filter((id) =>
    documents.some((doc) => doc.id === id && doc.status === 'completed'),
  );

  return (
    <div
      className="mv-enter space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em] text-[#181715]">
            Library
          </h1>
          <p className="mt-1 text-sm text-[#757067]">
            Upload and organize the PDF documents you want to ask questions
            about.
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          disabled={uploading}
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="mv-btn-primary"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          <span>{uploading ? 'Uploading…' : 'Upload PDF'}</span>
        </button>
      </header>

      {/* Active upload / background processing feedback */}
      {uploadingName && (
        <div className="flex items-center gap-3 rounded-lg border border-[#bdd4cb] bg-[#eaf2ef] px-4 py-3 text-sm text-[#1d4a3d]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span className="truncate">
            Uploading <strong>{uploadingName}</strong>…
          </span>
        </div>
      )}

      {!uploadingName && processingCount > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-[#e8c2b0] bg-[#fdf0ea] px-4 py-2.5 text-sm text-[#9e4f2b]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>
            {processingCount}{' '}
            {processingCount === 1 ? 'document is' : 'documents are'} processing
            in the background. Status updates automatically.
          </span>
        </div>
      )}

      {isDragging && (
        <div className="rounded-xl border-2 border-dashed border-[#1d4a3d] bg-[#eaf2ef] px-6 py-8 text-center text-sm font-medium text-[#1d4a3d]">
          Drop your PDF here to upload
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Selection action bar */}
      {selectedIds.length > 0 && (
        <div className="mv-enter flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#bdd4cb] bg-[#eaf2ef] px-4 py-2.5">
          <span className="text-sm font-medium text-[#15382e]">
            {selectedIds.length}{' '}
            {selectedIds.length === 1 ? 'document' : 'documents'} selected
            {selectedReadyIds.length < selectedIds.length && (
              <span className="ml-1.5 text-xs font-normal text-[#4e4a43]">
                (only ready documents can be used in research)
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-[#4e4a43] hover:bg-white/60"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={selectedReadyIds.length === 0}
              onClick={() => onStartResearchWithDocs(selectedReadyIds)}
              className="mv-btn-primary text-xs"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Start research ({selectedReadyIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Search, filter & view toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#938d82]" />
          <input
            id="document-search"
            name="search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documents…"
            aria-label="Search documents"
            className="mv-input pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-[#e5e1d8] bg-white p-0.5"
            role="group"
            aria-label="Filter by status"
          >
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  filter === item.value
                    ? 'bg-[#1d4a3d] text-white'
                    : 'text-[#5e5950] hover:text-[#181715]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            className="inline-flex rounded-lg border border-[#e5e1d8] bg-white p-0.5"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`rounded-md p-1.5 transition ${
                viewMode === 'grid'
                  ? 'bg-[#f3f1eb] text-[#181715]'
                  : 'text-[#938d82] hover:text-[#181715]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`rounded-md p-1.5 transition ${
                viewMode === 'list'
                  ? 'bg-[#f3f1eb] text-[#181715]'
                  : 'text-[#938d82] hover:text-[#181715]'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Documents */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="mv-surface h-40 animate-pulse" />
          ))}
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents uploaded yet"
          description="Drop a PDF anywhere on this page or click Upload PDF to add your first document."
          action={
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mv-btn-primary"
            >
              <Upload className="h-4 w-4" />
              <span>Upload PDF</span>
            </button>
          }
        />
      ) : filteredDocuments.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching documents"
          description="Try a different search term or clear your status filter."
          action={
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
              className="mv-btn-secondary"
            >
              Clear filters
            </button>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDocuments.map((doc, idx) => {
            const isSelected = selectedIds.includes(doc.id);
            return (
              <article
                key={doc.id}
                style={{ animationDelay: `${Math.min(idx * 35, 240)}ms` }}
                className={`mv-surface mv-enter flex flex-col p-5 transition duration-150 ${
                  isSelected
                    ? 'border-[#1d4a3d] bg-[#f8fbf9] ring-1 ring-[#1d4a3d]/20'
                    : 'hover:-translate-y-0.5 hover:border-[#cbc4b6] hover:shadow-[var(--shadow-lift)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(doc)}
                      aria-label={`Select ${doc.original_filename}`}
                      className="h-4 w-4 rounded border-[#d3cdc0] text-[#1d4a3d] focus:ring-[#1d4a3d]"
                    />
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaf2ef] text-[#1d4a3d]">
                      <FileText className="h-4 w-4" strokeWidth={1.8} />
                    </div>
                  </div>
                  <StatusBadge status={doc.status} />
                </div>

                <h3
                  className="mt-4 line-clamp-2 text-[15px] font-semibold leading-snug text-[#181715]"
                  title={doc.original_filename}
                >
                  {doc.original_filename}
                </h3>

                {doc.error_message && (
                  <p className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                    {doc.error_message}
                  </p>
                )}

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#efece5] pt-3.5 mt-5">
                  <span className="font-mono text-[11px] text-[#757067]">
                    {formatFileSize(doc.file_size)} · {formatDate(doc.created_at)}
                  </span>
                  <div className="flex items-center gap-1">
                    {doc.status === 'failed' && (
                      <button
                        type="button"
                        disabled={retryingId === doc.id}
                        onClick={() => void handleRetry(doc)}
                        aria-label={`Retry processing ${doc.original_filename}`}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#1d4a3d] transition hover:bg-[#eaf2ef] disabled:opacity-40"
                      >
                        <RotateCw
                          className={`h-3.5 w-3.5 ${retryingId === doc.id ? 'animate-spin' : ''}`}
                        />
                        <span>{retryingId === doc.id ? 'Queuing…' : 'Retry'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={deletingId === doc.id}
                      onClick={() => void handleDelete(doc)}
                      aria-label={`Delete ${doc.original_filename}`}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#757067] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{deletingId === doc.id ? 'Deleting…' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mv-surface overflow-x-auto">
          <table className="min-w-full divide-y divide-[#e5e1d8] text-left text-sm">
            <thead className="bg-[#f6f4ef]">
              <tr className="text-xs font-medium text-[#757067]">
                <th className="w-10 py-3 pl-4 pr-2">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-3 pr-4">Document</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="py-3 pl-4 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efece5]">
              {filteredDocuments.map((doc) => {
                const isSelected = selectedIds.includes(doc.id);
                return (
                  <tr
                    key={doc.id}
                    className={`transition ${
                      isSelected ? 'bg-[#eaf2ef]/50' : 'hover:bg-[#f9f8f5]'
                    }`}
                  >
                    <td className="py-3 pl-4 pr-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(doc)}
                        aria-label={`Select ${doc.original_filename}`}
                        className="h-4 w-4 rounded border-[#d3cdc0] text-[#1d4a3d] focus:ring-[#1d4a3d]"
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-[#1d4a3d]" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#181715]">
                            {doc.original_filename}
                          </div>
                          {doc.error_message && (
                            <div className="mt-0.5 text-xs text-rose-600">
                              {doc.error_message}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#5e5950]">
                      {formatFileSize(doc.file_size)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[#757067]">
                      {formatDate(doc.created_at)}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-4 pr-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {doc.status === 'failed' && (
                          <button
                            type="button"
                            disabled={retryingId === doc.id}
                            onClick={() => void handleRetry(doc)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#1d4a3d] transition hover:bg-[#eaf2ef] disabled:opacity-40"
                          >
                            <RotateCw
                              className={`h-3.5 w-3.5 ${retryingId === doc.id ? 'animate-spin' : ''}`}
                            />
                            <span>
                              {retryingId === doc.id ? 'Queuing…' : 'Retry'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={deletingId === doc.id}
                          onClick={() => void handleDelete(doc)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#757067] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            {deletingId === doc.id ? 'Deleting…' : 'Delete'}
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
