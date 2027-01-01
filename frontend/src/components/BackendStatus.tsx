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
  inverted?: boolean;
}

export function BackendStatus({
  compact = false,
  inverted = false,
}: BackendStatusProps) {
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
      ? inverted
        ? 'bg-emerald-400'
        : 'bg-emerald-600'
      : state.status === 'error'
        ? 'bg-rose-500'
        : 'bg-amber-500 animate-pulse';

  const label =
    state.status === 'connected'
      ? compact
        ? 'API connected'
        : `${state.data.service} is online`
      : state.status === 'error'
        ? 'API unreachable'
        : 'Checking status…';

  return (
    <div
      className={`inline-flex items-center gap-2 text-[11px] font-medium ${
        inverted ? 'text-white/75' : 'text-[#757067]'
      }`}
      title={
        state.status === 'error'
          ? `${state.message} (${API_BASE_URL}/health)`
          : `${API_BASE_URL}/health`
      }
      role="status"
      aria-live="polite"
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={handleRetry}
        disabled={state.status === 'loading'}
        aria-label="Refresh API status"
        className={`rounded p-0.5 transition disabled:opacity-40 ${
          inverted
            ? 'text-white/60 hover:text-white'
            : 'text-[#757067] hover:text-[#181715]'
        }`}
      >
        <RefreshCw
          className={`h-3 w-3 ${state.status === 'loading' ? 'animate-spin' : ''}`}
        />
      </button>
    </div>
  );
}
