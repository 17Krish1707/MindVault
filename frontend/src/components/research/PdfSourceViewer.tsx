import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { fetchDocumentFileBlob } from '../../api/documents';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export type HighlightStatus = 'idle' | 'highlighted' | 'not_matched';

interface PdfSourceViewerProps {
  documentId: string;
  filename: string;
  targetPage: number;
  highlightExcerpts: string[];
  onHighlightStatusChange?: (status: HighlightStatus) => void;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/-\s+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clearHighlights(container: HTMLElement): void {
  const spans = container.querySelectorAll('.mv-citation-highlight');
  spans.forEach((el) => el.classList.remove('mv-citation-highlight'));
}

function applyTextLayerHighlights(
  container: HTMLElement,
  excerpts: string[],
): boolean {
  clearHighlights(container);
  const cleanedExcerpts = excerpts
    .map((e) => normalizeText(e))
    .filter((e) => e.length >= 6);
  if (cleanedExcerpts.length === 0) return false;

  const textLayer = container.querySelector('.react-pdf__Page__textContent');
  if (!textLayer) return false;

  const spans = Array.from(textLayer.querySelectorAll('span')).filter(
    (s) => (s.textContent ?? '').trim().length > 0,
  );
  if (spans.length === 0) return false;

  let combined = '';
  const ranges: Array<{ span: HTMLSpanElement; start: number; end: number }> = [];

  for (const span of spans) {
    const text = normalizeText(span.textContent ?? '');
    if (!text) continue;
    if (combined.length > 0) combined += ' ';
    const start = combined.length;
    combined += text;
    ranges.push({ span, start, end: combined.length });
  }

  let firstMatchedSpan: HTMLSpanElement | null = null;
  let matchedAny = false;

  for (const excerpt of cleanedExcerpts) {
    const candidates = [excerpt];
    const words = excerpt.split(' ');
    if (words.length > 8) {
      candidates.push(words.slice(0, 8).join(' '));
      candidates.push(words.slice(0, 5).join(' '));
    }

    for (const needle of candidates) {
      const idx = combined.indexOf(needle);
      if (idx === -1) continue;
      const matchEnd = idx + needle.length;
      for (const r of ranges) {
        if (r.end > idx && r.start < matchEnd) {
          r.span.classList.add('mv-citation-highlight');
          if (!firstMatchedSpan) firstMatchedSpan = r.span;
          matchedAny = true;
        }
      }
      break;
    }
  }

  if (firstMatchedSpan) {
    firstMatchedSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return matchedAny;
}

export function PdfSourceViewer({
  documentId,
  filename,
  targetPage,
  highlightExcerpts,
  onHighlightStatusChange,
}: PdfSourceViewerProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const safeTarget = Math.max(1, targetPage);
  const [manualPage, setManualPage] = useState<{
    target: number;
    page: number;
  } | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [containerWidth, setContainerWidth] = useState<number>(360);
  const [renderTick, setRenderTick] = useState(0);

  const viewportRef = useRef<HTMLDivElement>(null);

  // Derive current page cleanly without synchronous setState in useEffect.
  const rawPage =
    manualPage && manualPage.target === safeTarget
      ? manualPage.page
      : safeTarget;
  const pageNumber = numPages > 0 ? Math.min(Math.max(1, rawPage), numPages) : rawPage;

  // Track container width for responsive fit-to-width rendering.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(220, Math.floor(el.clientWidth - 24));
      setContainerWidth(next);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fetch authorized PDF bytes and revoke Blob URL cleanly on unmount.
  // Parent passes key={documentId} so switching documents mounts cleanly.
  useEffect(() => {
    const controller = new AbortController();
    let activeUrl: string | null = null;

    fetchDocumentFileBlob(documentId, controller.signal)
      .then((blob) => {
        activeUrl = URL.createObjectURL(blob);
        setBlobUrl(activeUrl);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load PDF preview.',
        );
      })
      .finally(() => {
        setLoadingPdf(false);
      });

    return () => {
      controller.abort();
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [documentId]);

  const runHighlight = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    if (highlightExcerpts.length === 0) {
      clearHighlights(el);
      onHighlightStatusChange?.('idle');
      return;
    }
    const matched = applyTextLayerHighlights(el, highlightExcerpts);
    onHighlightStatusChange?.(matched ? 'highlighted' : 'not_matched');
  }, [highlightExcerpts, onHighlightStatusChange]);

  useEffect(() => {
    if (renderTick > 0) {
      runHighlight();
    }
  }, [renderTick, runHighlight]);

  const goToPage = (next: number) => {
    const clamped = numPages > 0 ? Math.min(Math.max(1, next), numPages) : Math.max(1, next);
    setManualPage({ target: safeTarget, page: clamped });
  };

  const pageWidth = Math.round(containerWidth * zoom);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ddd7ca] bg-[#efece3] px-3 py-2">
        <div
          className="max-w-[175px] truncate font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#4a463f]"
          title={filename}
        >
          {filename}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={pageNumber <= 1 || numPages === 0}
            onClick={() => goToPage(pageNumber - 1)}
            aria-label="Previous page"
            className="rounded-[2px] p-1 text-[#4a463f] transition hover:bg-[#e1dbd0] disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[54px] text-center font-mono text-[11px] text-[#4a463f]">
            {numPages > 0 ? `${pageNumber} / ${numPages}` : '—'}
          </span>
          <button
            type="button"
            disabled={numPages === 0 || pageNumber >= numPages}
            onClick={() => goToPage(pageNumber + 1)}
            aria-label="Next page"
            className="rounded-[2px] p-1 text-[#4a463f] transition hover:bg-[#e1dbd0] disabled:opacity-30"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-3.5 w-px bg-[#c4bba8]" aria-hidden="true" />

          <button
            type="button"
            disabled={zoom <= 0.75}
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            aria-label="Zoom out"
            className="rounded-[2px] p-1 text-[#4a463f] transition hover:bg-[#e1dbd0] disabled:opacity-30"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Fit to width"
            title="Fit to width"
            className="rounded-[2px] p-1 text-[#4a463f] transition hover:bg-[#e1dbd0]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={zoom >= 2}
            onClick={() => setZoom((z) => Math.min(2, +(z + 0.25).toFixed(2)))}
            aria-label="Zoom in"
            className="rounded-[2px] p-1 text-[#4a463f] transition hover:bg-[#e1dbd0] disabled:opacity-30"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* PDF canvas viewport */}
      <div
        ref={viewportRef}
        className="mv-scroll flex-1 overflow-auto bg-[#e8e3d7] p-3"
      >
        {loadingPdf ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 font-mono text-[11px] text-[#5c584f]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1e3f35]" />
            <span>Loading authorized PDF…</span>
          </div>
        ) : loadError ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 border-l-2 border-[#9b2c2c] bg-[#f9ecec] p-4 text-center text-xs text-[#7f1d1d]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        ) : blobUrl ? (
          <Document
            file={blobUrl}
            onLoadSuccess={({ numPages: total }) => {
              setNumPages(total);
            }}
            onLoadError={() => setLoadError('Could not render this PDF file.')}
            loading={
              <div className="flex min-h-[260px] items-center justify-center text-xs text-zinc-500">
                Rendering document…
              </div>
            }
          >
            <div className="mv-pdf-page flex justify-center">
              <Page
                pageNumber={pageNumber}
                width={pageWidth}
                renderTextLayer
                renderAnnotationLayer={false}
                onRenderTextLayerSuccess={() =>
                  setRenderTick((tick) => tick + 1)
                }
              />
            </div>
          </Document>
        ) : null}
      </div>
    </div>
  );
}
