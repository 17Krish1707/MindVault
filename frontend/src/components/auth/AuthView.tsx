import { useState, type FormEvent } from 'react';
import { loginUser, registerUser, type AuthUser } from '../../api/auth';
import { BackendStatus } from '../BackendStatus';
import { BrandMark } from '../ui/BrandMark';

type Mode = 'login' | 'register';

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

const TENETS = [
  {
    index: '01',
    title: 'Grounded Inquiry',
    body: 'Questions are answered strictly from passages retrieved inside your uploaded PDFs.',
  },
  {
    index: '02',
    title: 'Verifiable Folios',
    body: 'Every citation links directly to the source volume, page number, and supporting excerpt.',
  },
  {
    index: '03',
    title: 'Private Archive',
    body: 'Argon2id credentials, short-lived JWTs, and rotating HttpOnly refresh sessions.',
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
    <div className="min-h-screen bg-[#f6f3ec] lg:grid lg:grid-cols-12">
      {/* Left monograph panel — deep pine ink */}
      <div className="hidden flex-col justify-between bg-[#162a24] p-12 text-[#f6f3ec] lg:col-span-6 lg:flex xl:p-16">
        <BrandMark inverted />

        <div className="max-w-lg">
          <div className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9bfb5]">
            Editorial Intelligence
          </div>
          <h1 className="mt-5 font-editorial text-[46px] font-normal leading-[1.08] tracking-[-0.025em] text-[#f6f3ec]">
            Read closely.
            <br />
            <em className="italic text-[#d9b399]">Cite every claim.</em>
          </h1>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-[#c6d3cd]">
            MindVault is a quiet workspace for investigating dense PDFs —
            connecting structured research notes directly to the original pages
            that support them.
          </p>

          <dl className="mt-12 divide-y divide-[#f6f3ec]/15 border-t border-b border-[#f6f3ec]/15">
            {TENETS.map((item) => (
              <div key={item.index} className="grid grid-cols-[36px_1fr] gap-3 py-4">
                <dt className="font-mono text-[11px] text-[#d9b399]">
                  {item.index}
                </dt>
                <dd>
                  <div className="text-[13px] font-medium text-[#f6f3ec]">
                    {item.title}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#a9bfb5]">
                    {item.body}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <BackendStatus inverted />
      </div>

      {/* Right form surface — warm archival paper */}
      <div className="flex min-h-screen flex-col items-center justify-center px-6 py-12 lg:col-span-6">
        <div className="mb-10 flex w-full max-w-sm items-center justify-between lg:hidden">
          <BrandMark />
          <BackendStatus compact />
        </div>

        <div className="w-full max-w-sm">
          {/* Underline tab switch */}
          <div className="flex gap-6 border-b border-[#ddd7ca]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`-mb-px border-b-2 pb-2.5 text-[13px] font-medium transition ${
                mode === 'login'
                  ? 'border-[#1e3f35] text-[#161513]'
                  : 'border-transparent text-[#767066] hover:text-[#161513]'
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
              className={`-mb-px border-b-2 pb-2.5 text-[13px] font-medium transition ${
                mode === 'register'
                  ? 'border-[#1e3f35] text-[#161513]'
                  : 'border-transparent text-[#767066] hover:text-[#161513]'
              }`}
            >
              Create account
            </button>
          </div>

          <h2 className="mt-7 font-editorial text-3xl font-normal tracking-[-0.02em] text-[#161513]">
            {mode === 'login' ? 'Enter your archive.' : 'Open a new archive.'}
          </h2>
          <p className="mt-2 text-sm text-[#5c584f]">
            {mode === 'login'
              ? 'Sign in to continue your research sessions.'
              : 'Create a private workspace with your email address.'}
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-7 space-y-5">
            <div>
              <label
                htmlFor="auth-email"
                className="mv-kicker block text-[#4a463f]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@institution.edu"
                className="mv-input mt-2"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mv-kicker block text-[#4a463f]"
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
                  mode === 'register' ? 'Minimum 8 characters' : 'Enter password'
                }
                className="mv-input mt-2"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="border-l-2 border-[#9b2c2c] bg-[#f9ecec] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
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
                  ? 'Entering archive…'
                  : 'Creating archive…'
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
