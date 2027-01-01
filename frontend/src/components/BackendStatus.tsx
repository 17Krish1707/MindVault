import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  API_BASE_URL,
  fetchHealthStatus,
  type HealthResponse,
} from '../api/health';

type ConnectionState =
  | { status: 'loading' }
  | { status: 'connected'; data: HealthResponse }
  | { status: 'error'; message: string };

interface BackendStatusProps {
  compact?: boolean;
}

export function BackendStatus({ compact = false }: BackendStatusProps) {
  const [state, setState] = useState<ConnectionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetchHealthStatus(controller.signal)
      .then((data) => {
        setState({ status: 'connected', data });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        const message =
          error instanceof Error ? error.message : 'Unable to reach API';
        setState({ status: 'error', message });
      });

    return () => controller.abort();
  }, [attempt]);

  const handleRetry = () => {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  };

  const dotClass =
    state.status === 'connected'
      ? 'bg-emerald-500'
      : state.status === 'error'
        ? 'bg-rose-500'
        : 'bg-amber-500 animate-pulse';

  const label =
    state.status === 'connected'
      ? compact
        ? 'API online'
        : `${state.data.service}: ${state.data.status}`
      : state.status === 'error'
        ? 'API offline'
        : 'Checking API…';

  return (
    <div
      className="flex items-center justify-between gap-2 rounded-lg border border-[#e4e4e0] bg-[#f8f8f6] px-2.5 py-1.5"
      title={
        state.status === 'error'
          ? `${state.message} (${API_BASE_URL}/health)`
          : `${API_BASE_URL}/health`
      }
      role="status"
      aria-live="polite"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="truncate text-[11px] font-medium text-zinc-600">
          {label}
        </span>
      </div>
      <button
        type="button"
        onClick={handleRetry}
        disabled={state.status === 'loading'}
        aria-label="Check API status"
        className="rounded p-0.5 text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-700 disabled:opacity-40"
      >
        <RefreshCw
          className={`h-3 w-3 ${state.status === 'loading' ? 'animate-spin' : ''}`}
        />
      </button>
    </div>
  );
}
