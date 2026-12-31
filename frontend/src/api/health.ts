export interface HealthResponse {
  status: string;
  service: string;
}

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;

export const API_BASE_URL = (rawBaseUrl?.trim() || 'http://localhost:8000').replace(
  /\/+$/,
  '',
);

export async function fetchHealthStatus(
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/health`, { signal });

  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }

  const data = (await response.json()) as HealthResponse;

  if (typeof data.status !== 'string' || typeof data.service !== 'string') {
    throw new Error('Unexpected health response format from API');
  }

  return data;
}
