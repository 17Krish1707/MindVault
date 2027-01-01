import { useEffect, useState } from 'react';
import { logoutUser, restoreSession, type AuthUser } from './api/auth';
import { setUnauthorizedHandler } from './api/client';
import { AuthForm } from './components/AuthForm';
import { BackendStatus } from './components/BackendStatus';
import { ChatWorkspace } from './components/ChatWorkspace';
import { DocumentLibrary } from './components/DocumentLibrary';

type ActiveTab = 'documents' | 'chat';

function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('documents');

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });

    let active = true;
    restoreSession()
      .then((restoredUser) => {
        if (active) {
          setUser(restoredUser);
        }
      })
      .finally(() => {
        if (active) {
          setRestoring(false);
        }
      });

    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, []);

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setActiveTab('documents');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white shadow-sm">
              MV
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight text-slate-900">
                MindVault
              </h1>
              <p className="text-xs text-slate-500">
                Document Intelligence &amp; Research Platform
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <BackendStatus />
            {user && (
              <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
                <span className="text-xs font-medium text-slate-700">
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
                >
                  Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        {restoring ? (
          <div className="py-16 text-center text-sm text-slate-500">
            Restoring session...
          </div>
        ) : user ? (
          <div className="space-y-6">
            <nav className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setActiveTab('documents')}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
                  activeTab === 'documents'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Documents
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
                  activeTab === 'chat'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Research Chat
              </button>
            </nav>

            {activeTab === 'documents' ? (
              <DocumentLibrary />
            ) : (
              <ChatWorkspace />
            )}
          </div>
        ) : (
          <div className="space-y-8">
            <div className="text-center">
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
                Milestone 1.5 · Core RAG Pipeline
              </span>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
                Your workspace for grounded document research.
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
                Sign in or create an account to upload PDFs, start research
                conversations, and ask cited questions.
              </p>
            </div>

            <AuthForm onAuthenticated={setUser} />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
