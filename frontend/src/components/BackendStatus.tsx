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
        ? 'bg-[#6fbf9a]'
        : 'bg-[#1e3f35]'
      : state.status === 'error'
        ? 'bg-[#c55a5a]'
        : 'bg-[#a65e3a] animate-pulse';

  const label =
    state.status === 'connected'
      ? compact
        ? 'System online'
        : `${state.data.service} · online`
      : state.status === 'error'
        ? 'System offline'
        : 'Checking…';

  return (
    <div
      className={`inline-flex items-center gap-2 font-mono text-[10px] tracking-[0.06em] uppercase ${
        inverted ? 'text-[#f6f3ec]/70' : 'text-[#767066]'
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
        aria-label="Check API status"
        className={`rounded p-0.5 transition disabled:opacity-40 ${
          inverted
            ? 'text-[#f6f3ec]/50 hover:text-[#f6f3ec]'
            : 'text-[#767066] hover:text-[#161513]'
        }`}
      >
        <RefreshCw
          className={`h-2.5 w-2.5 ${state.status === 'loading' ? 'animate-spin' : ''}`}
        />
      </button>
    </div>
  );
}
