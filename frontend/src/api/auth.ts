import {
  apiFetch,
  extractErrorMessage,
  refreshAccessToken,
  setAccessToken,
  type AuthUser,
  type RefreshResult,
} from './client';

export type { AuthUser };

export async function registerUser(
  email: string,
  password: string,
): Promise<AuthUser> {
  const response = await apiFetch(
    '/api/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
    false,
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Registration failed. Please try again.'),
    );
  }

  return (await response.json()) as AuthUser;
}

export async function loginUser(
  email: string,
  password: string,
): Promise<AuthUser> {
  const response = await apiFetch(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
    false,
  );

  if (!response.ok) {
    throw new Error(
      await extractErrorMessage(response, 'Invalid email or password.'),
    );
  }

  const data = (await response.json()) as RefreshResult;
  setAccessToken(data.access_token);
  return data.user;
}

export async function restoreSession(): Promise<AuthUser | null> {
  const refreshed = await refreshAccessToken();
  return refreshed ? refreshed.user : null;
}

export async function logoutUser(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }, false);
  } finally {
    setAccessToken(null);
  }
}
