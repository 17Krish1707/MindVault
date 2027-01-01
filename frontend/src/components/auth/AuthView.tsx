import { useState, type FormEvent } from 'react';
import { BookOpen, FileSearch, ShieldCheck } from 'lucide-react';
import { loginUser, registerUser, type AuthUser } from '../../api/auth';
import { BackendStatus } from '../BackendStatus';
import { BrandMark } from '../ui/BrandMark';

type Mode = 'login' | 'register';

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

const HIGHLIGHTS = [
  {
    icon: FileSearch,
    title: 'Multi-document semantic search',
    description:
      'Retrieve relevant passages across your entire PDF corpus using pgvector cosine similarity.',
  },
  {
    icon: BookOpen,
    title: 'Verifiable page-level citations',
    description:
      'Every generated answer links directly back to the exact source document and page number.',
  },
  {
    icon: ShieldCheck,
    title: 'Private, isolated library',
    description:
      'Argon2id hashing, short-lived JWTs, rotating HttpOnly refresh cookies, and per-user ownership.',
  },
];

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'register') {
        await registerUser(email.trim(), password);
      }
      const user = await loginUser(email.trim(), password);
      onAuthenticated(user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Authentication request failed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f8f6] lg:grid lg:grid-cols-12">
      {/* Left editorial panel */}
      <div className="hidden flex-col justify-between border-r border-[#e4e4e0] bg-white p-12 lg:col-span-6 lg:flex">
        <BrandMark />

        <div className="max-w-lg">
          <span className="inline-flex items-center rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-3 py-1 text-xs font-medium text-[#3730a3]">
            AI-Powered Research Workspace
          </span>
          <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight text-zinc-900">
            Turn dense PDFs into verifiable knowledge.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-zinc-600">
            MindVault organizes your research library, retrieves grounded
            passages across multiple documents, and delivers cited answers you
            can actually trust.
          </p>

          <ul className="mt-10 space-y-5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e4e4e0] bg-[#f8f8f6] text-[#3730a3]">
                    <Icon className="h-4 w-4" strokeWidth={1.85} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900">
                      {item.title}
                    </h2>
                    <p className="mt-0.5 text-sm text-zinc-500">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="w-fit">
          <BackendStatus />
        </div>
      </div>

      {/* Right auth panel */}
      <div className="flex min-h-screen flex-col items-center justify-center px-6 py-12 lg:col-span-6">
        <div className="mb-8 flex w-full max-w-md items-center justify-between lg:hidden">
          <BrandMark />
          <BackendStatus compact />
        </div>

        <div className="mv-card w-full max-w-md p-8">
          <div className="mb-6 flex rounded-lg border border-[#e4e4e0] bg-[#f3f3f0] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                mode === 'login'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                mode === 'register'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-zinc-900">
            {mode === 'login'
              ? 'Sign in to MindVault'
              : 'Create your workspace account'}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {mode === 'login'
              ? 'Enter your credentials to open your research workspace.'
              : 'Register with your email to start uploading PDFs.'}
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-zinc-700"
              >
                Email
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mv-input mt-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-zinc-700"
              >
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={
                  mode === 'login' ? 'current-password' : 'new-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === 'register'
                    ? 'At least 8 characters'
                    : 'Enter your password'
                }
                className="mv-input mt-1.5"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mv-btn-primary w-full py-2.5"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in…'
                  : 'Creating account…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
