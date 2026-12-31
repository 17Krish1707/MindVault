import { useEffect, useState } from 'react';
import {
  API_BASE_URL,
  fetchHealthStatus,
  type HealthResponse,
} from '../api/health';

type ConnectionState =
  | { status: 'loading' }
  | { status: 'connected'; data: HealthResponse }
  | { status: 'error'; message: string };

export function BackendStatus() {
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

  const badgeStyles =
    state.status === 'connected'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : state.status === 'error'
        ? 'border-rose-200 bg-rose-50 text-rose-800'
        : 'border-amber-200 bg-amber-50 text-amber-800';

  const dotStyles =
    state.status === 'connected'
      ? 'bg-emerald-500'
      : state.status === 'error'
        ? 'bg-rose-500'
        : 'bg-amber-500 animate-pulse';

  const label =
    state.status === 'connected'
      ? `${state.data.service}: ${state.data.status}`
      : state.status === 'error'
        ? 'Backend unreachable'
        : 'Checking backend...';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${badgeStyles}`}
        title={
          state.status === 'error'
            ? `${state.message} (${API_BASE_URL}/health)`
            : `${API_BASE_URL}/health`
        }
        role="status"
        aria-live="polite"
      >
        <span className={`h-2 w-2 rounded-full ${dotStyles}`} aria-hidden="true" />
        <span>{label}</span>
      </div>

      <button
        type="button"
        onClick={handleRetry}
        disabled={state.status === 'loading'}
        className="rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {state.status === 'loading' ? 'Checking...' : 'Retry'}
      </button>
    </div>
  );
}
