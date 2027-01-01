import { useState, type FormEvent } from 'react';
import { FileCheck2, FileSearch, ShieldCheck } from 'lucide-react';
import { loginUser, registerUser, type AuthUser } from '../../api/auth';
import { BackendStatus } from '../BackendStatus';
import { BrandMark } from '../ui/BrandMark';

type Mode = 'login' | 'register';

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

const FEATURES = [
  {
    icon: FileSearch,
    title: 'Search across your PDFs',
    body: 'Upload documents once and ask natural questions across multiple files.',
  },
  {
    icon: FileCheck2,
    title: 'Click citations to verify',
    body: 'Every answer links directly to the exact PDF page and supporting quote.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by default',
    body: 'Your documents stay isolated to your account with secure session handling.',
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
        err instanceof Error ? err.message : 'Something went wrong. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f9f8f5] lg:grid lg:grid-cols-12">
      {/* Left brand panel */}
      <div
        className="hidden flex-col justify-between p-12 text-white lg:col-span-6 lg:flex xl:p-16"
        style={{
          background:
            'radial-gradient(ellipse 90% 60% at 15% 15%, rgba(62, 133, 110, 0.28), transparent 65%), #132c25',
        }}
      >
        <BrandMark inverted />

        <div className="mv-enter max-w-md">
          <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-[-0.03em] text-white xl:text-[42px]">
            Ask your PDFs. Verify every answer.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#c6d8d2]">
            A focused workspace for reading documents, asking questions, and
            checking the exact source pages behind every response.
          </p>

          <ul className="mt-10 space-y-5">
            {FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#e7c4b0] ring-1 ring-white/15">
                    <Icon className="h-4 w-4" strokeWidth={1.85} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#b2c7bf]">
                      {item.body}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <BackendStatus inverted />
      </div>

      {/* Right auth form */}
      <div className="flex min-h-screen flex-col items-center justify-center px-6 py-12 lg:col-span-6">
        <div className="mb-8 flex w-full max-w-sm items-center justify-between lg:hidden">
          <BrandMark />
          <BackendStatus compact />
        </div>

        <div className="mv-surface mv-enter w-full max-w-sm p-7">
          <div className="mb-6 flex rounded-lg bg-[#f3f1eb] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                mode === 'login'
                  ? 'bg-white text-[#181715] shadow-xs'
                  : 'text-[#757067] hover:text-[#181715]'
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
                  ? 'bg-white text-[#181715] shadow-xs'
                  : 'text-[#757067] hover:text-[#181715]'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="font-display text-xl font-semibold tracking-tight text-[#181715]">
            {mode === 'login' ? 'Welcome back' : 'Get started'}
          </h2>
          <p className="mt-1 text-sm text-[#757067]">
            {mode === 'login'
              ? 'Sign in to access your documents and conversations.'
              : 'Create an account to upload PDFs and start researching.'}
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            <div>
              <label htmlFor="auth-email" className="mv-label block">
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
              <label htmlFor="auth-password" className="mv-label block">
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
                  mode === 'register' ? 'At least 8 characters' : 'Enter password'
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
