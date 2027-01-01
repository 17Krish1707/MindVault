import { API_BASE_URL } from './health';

// Access token lives strictly in memory (never localStorage or sessionStorage).
let accessToken: string | null = null;
let refreshPromise: Promise<RefreshResult | null> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export interface AuthUser {
  id: string;
  email: string;
  created_at: string;
}

export interface RefreshResult {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function refreshAccessToken(): Promise<RefreshResult | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        setAccessToken(null);
        return null;
      }

      const data = (await response.json()) as RefreshResult;
      setAccessToken(data.access_token);
      return data;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function extractErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === 'string' && body.detail.trim()) {
      return body.detail;
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      const first = body.detail[0] as { msg?: string };
      if (typeof first.msg === 'string') {
        return first.msg;
      }
    }
  } catch {
    // Ignore JSON parse failures and use fallback message.
  }
  return fallback;
}

const NO_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

export async function apiFetch(
  path: string,
  options: RequestInit = {},
  retryOnUnauthorized = true,
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (
    response.status === 401 &&
    retryOnUnauthorized &&
    !NO_REFRESH_PATHS.has(path)
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiFetch(path, options, false);
    }

    setAccessToken(null);
    unauthorizedHandler?.();
  }

  return response;
}
