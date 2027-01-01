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
  BookMarked,
  FolderOpen,
  LayoutGrid,
  List,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteDocument,
  listDocuments,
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
  { value: 'completed', label: 'Indexed' },
  { value: 'processing', label: 'Indexing' },
  { value: 'failed', label: 'Failed' },
];

function spineColor(status: DocumentStatus): string {
  switch (status) {
    case 'completed':
      return 'bg-[#1e3f35]';
    case 'failed':
      return 'bg-[#9b2c2c]';
    case 'processing':
      return 'bg-[#a65e3a]';
    default:
      return 'bg-[#9f9686]';
  }
}

export function DocumentLibraryView({
  onStartResearchWithDocs,
}: DocumentLibraryViewProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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
            err instanceof Error ? err.message : 'Unable to load archive.',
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

  const filteredDocuments = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((doc) => {
      if (filter !== 'all' && doc.status !== filter) return false;
      if (q && !doc.original_filename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [documents, filter, query]);

  const handleUploadFile = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const created = await uploadDocument(file);
      setDocuments((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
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
      `Remove "${doc.original_filename}" from your archive? This deletes the file and all indexed passages.`,
    );
    if (!confirmed) return;

    setError(null);
    setDeletingId(doc.id);
    try {
      await deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setSelectedIds((prev) => prev.filter((id) => id !== doc.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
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

  const selectedIndexedIds = selectedIds.filter((id) =>
    documents.some((doc) => doc.id === id && doc.status === 'completed'),
  );

  return (
    <div
      className="space-y-8"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Editorial Header */}
      <header className="border-b border-[#161513] pb-7">
        <span className="mv-kicker">02 · Document Archive</span>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="font-editorial text-4xl font-normal tracking-[-0.025em] text-[#161513]">
              Your <em className="italic text-[#1e3f35]">volumes</em>
            </h1>
            <p className="mt-2 max-w-lg text-sm text-[#5c584f]">
              Every uploaded PDF is indexed locally for semantic retrieval and
              page-level citation lookup. Drop a file anywhere to add it.
            </p>
          </div>

          <label
            className={`mv-btn-primary ${uploading ? 'pointer-events-none opacity-60' : ''}`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Indexing PDF…' : 'Add PDF Volume'}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              disabled={uploading}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>
      </header>

      {isDragging && (
        <div className="border border-dashed border-[#1e3f35] bg-[#e8efec] px-6 py-8 text-center font-editorial text-lg text-[#1e3f35]">
          Release to add this PDF to your archive
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border-l-2 border-[#9b2c2c] bg-[#f9ecec] px-4 py-3 text-sm text-[#7f1d1d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Selection Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1e3f35]/30 bg-[#e8efec] px-4 py-3">
          <span className="font-mono text-xs text-[#152e27]">
            {selectedIds.length}{' '}
            {selectedIds.length === 1 ? 'VOLUME' : 'VOLUMES'} SELECTED
            {selectedIndexedIds.length < selectedIds.length && (
              <span className="ml-2 font-sans text-[#4a463f]">
                (only indexed volumes can be queried)
              </span>
            )}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#4a463f] hover:text-[#161513]"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={selectedIndexedIds.length === 0}
              onClick={() => onStartResearchWithDocs(selectedIndexedIds)}
              className="mv-btn-primary text-xs"
            >
              <BookMarked className="h-3.5 w-3.5" />
              <span>Investigate ({selectedIndexedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Integrated editorial toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#ddd7ca]">
        <div className="flex flex-wrap items-center gap-5" role="tablist" aria-label="Filter by status">
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(item.value)}
                className={`-mb-px border-b-2 pb-2.5 font-mono text-[11px] uppercase tracking-[0.08em] transition ${
                  active
                    ? 'border-[#1e3f35] font-medium text-[#161513]'
                    : 'border-transparent text-[#767066] hover:text-[#161513]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4 pb-1.5">
          <div className="relative w-56 sm:w-64">
            <Search className="pointer-events-none absolute left-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#767066]" />
            <input
              id="document-search"
              name="search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by title…"
              aria-label="Search documents"
              className="w-full border-0 bg-transparent py-1 pl-5 text-sm text-[#161513] placeholder:text-[#767066] focus:outline-none"
            />
          </div>

          <div
            className="inline-flex items-center gap-1"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Folio shelf view"
              className={`rounded-[2px] p-1.5 transition ${
                viewMode === 'grid'
                  ? 'bg-[#1e3f35] text-[#f6f3ec]'
                  : 'text-[#767066] hover:bg-[#efece3] hover:text-[#161513]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="Ledger list view"
              className={`rounded-[2px] p-1.5 transition ${
                viewMode === 'list'
                  ? 'bg-[#1e3f35] text-[#f6f3ec]'
                  : 'text-[#767066] hover:bg-[#efece3] hover:text-[#161513]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-48 animate-pulse border border-[#ddd7ca] bg-[#efece3]/60"
            />
          ))}
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Empty archive"
          description="Add your first PDF volume to begin indexing pages and asking cited research questions."
          action={
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mv-btn-primary"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Add first PDF</span>
            </button>
          }
        />
      ) : filteredDocuments.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matches"
          description="No volumes matched your current search term or filter."
          action={
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
              className="mv-btn-secondary"
            >
              Reset filter
            </button>
          }
        />
      ) : viewMode === 'grid' ? (
        /* Archival Folio Covers */
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDocuments.map((doc, idx) => {
            const isSelected = selectedIds.includes(doc.id);
            const cleanTitle = doc.original_filename.replace(/\.pdf$/i, '');
            return (
              <article
                key={doc.id}
                className={`mv-folio group relative flex min-h-[210px] flex-col p-6 pl-7 transition ${
                  isSelected
                    ? 'border-[#1e3f35] bg-[#f4f7f5]'
                    : 'hover:border-[#9f9686]'
                }`}
              >
                {/* Book spine rule */}
                <span
                  className={`absolute inset-y-0 left-0 w-[4px] ${spineColor(doc.status)}`}
                  aria-hidden="true"
                />

                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(doc)}
                      aria-label={`Select ${doc.original_filename}`}
                      className="h-3.5 w-3.5 rounded-[2px] border-[#c4bba8] text-[#1e3f35] focus:ring-[#1e3f35]"
                    />
                    <span className="font-mono text-[10px] tracking-[0.08em] text-[#9f9686]">
                      VOL. {String(idx + 1).padStart(2, '0')}
                    </span>
                  </div>
                  <StatusBadge status={doc.status} />
                </div>

                <h3
                  className="mt-5 line-clamp-3 font-editorial text-[22px] font-normal leading-[1.2] text-[#161513]"
                  title={doc.original_filename}
                >
                  {cleanTitle}
                </h3>

                {doc.error_message && (
                  <p className="mt-3 border-l-2 border-[#9b2c2c] bg-[#f9ecec] px-2.5 py-1.5 text-xs text-[#7f1d1d]">
                    {doc.error_message}
                  </p>
                )}

                <div className="mt-auto flex items-end justify-between gap-2 border-t border-[#e8e3d6] pt-4">
                  <div className="font-mono text-[10px] leading-relaxed text-[#767066]">
                    <div>{formatFileSize(doc.file_size)} · PDF</div>
                    <div>{formatDate(doc.created_at)}</div>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === doc.id}
                    onClick={() => void handleDelete(doc)}
                    aria-label={`Delete ${doc.original_filename}`}
                    className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[#767066] transition hover:text-[#9b2c2c] disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{deletingId === doc.id ? 'Removing…' : 'Remove'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Editorial Ledger Table */
        <div className="overflow-x-auto border-t border-[#161513]">
          <table className="min-w-full divide-y divide-[#ddd7ca] text-left text-sm">
            <thead>
              <tr className="mv-kicker">
                <th className="w-10 py-3 pr-2">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-3 pr-4">Volume Title</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Added</th>
                <th className="py-3 pl-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ddd7ca]">
              {filteredDocuments.map((doc) => {
                const isSelected = selectedIds.includes(doc.id);
                return (
                  <tr
                    key={doc.id}
                    className={`transition ${
                      isSelected ? 'bg-[#e8efec]/60' : 'hover:bg-[#efece3]/50'
                    }`}
                  >
                    <td className="py-3.5 pr-2">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(doc)}
                        aria-label={`Select ${doc.original_filename}`}
                        className="h-3.5 w-3.5 rounded-[2px] border-[#c4bba8] text-[#1e3f35] focus:ring-[#1e3f35]"
                      />
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="font-editorial text-[17px] text-[#161513]">
                        {doc.original_filename}
                      </div>
                      {doc.error_message && (
                        <div className="mt-0.5 text-xs text-[#9b2c2c]">
                          {doc.error_message}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-[#5c584f]">
                      {formatFileSize(doc.file_size)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-[#767066]">
                      {formatDate(doc.created_at)}
                    </td>
                    <td className="whitespace-nowrap py-3.5 pl-4 text-right">
                      <button
                        type="button"
                        disabled={deletingId === doc.id}
                        onClick={() => void handleDelete(doc)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[#767066] transition hover:text-[#9b2c2c] disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>
                          {deletingId === doc.id ? 'Removing…' : 'Remove'}
                        </span>
                      </button>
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
