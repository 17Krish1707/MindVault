import { useEffect, useState } from 'react';
import { logoutUser, restoreSession, type AuthUser } from './api/auth';
import { setUnauthorizedHandler } from './api/client';
import { AuthView } from './components/auth/AuthView';
import { DashboardView } from './components/dashboard/DashboardView';
import { DocumentLibraryView } from './components/documents/DocumentLibraryView';
import { AppShell, type NavSection } from './components/layout/AppShell';
import { ResearchStudioView } from './components/research/ResearchStudioView';

function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [pendingConversationId, setPendingConversationId] = useState<
    string | null
  >(null);
  const [pendingDocIds, setPendingDocIds] = useState<string[]>([]);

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

  const navigateTo = (section: NavSection) => {
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setActiveSection('dashboard');
    setPendingConversationId(null);
    setPendingDocIds([]);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenConversation = (conversationId: string) => {
    setPendingConversationId(conversationId);
    setPendingDocIds([]);
    navigateTo('research');
  };

  const handleStartResearchWithDocs = (documentIds: string[]) => {
    setPendingConversationId(null);
    setPendingDocIds(documentIds);
    navigateTo('research');
  };

  const consumeResearchDeepLink = () => {
    setPendingConversationId(null);
    setPendingDocIds([]);
  };

  if (restoring) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f8f8f6] text-sm text-zinc-500">
        Restoring workspace session…
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={setUser} />;
  }

  return (
    <AppShell
      user={user}
      activeSection={activeSection}
      onNavigate={navigateTo}
      onLogout={() => void handleLogout()}
      fullBleed={activeSection === 'research'}
    >
      {activeSection === 'dashboard' && (
        <DashboardView
          user={user}
          onGoToDocuments={() => navigateTo('documents')}
          onStartResearch={() => {
            setPendingConversationId(null);
            setPendingDocIds([]);
            navigateTo('research');
          }}
          onOpenConversation={handleOpenConversation}
        />
      )}

      {activeSection === 'documents' && (
        <DocumentLibraryView
          onStartResearchWithDocs={handleStartResearchWithDocs}
        />
      )}

      {activeSection === 'research' && (
        <ResearchStudioView
          initialConversationId={pendingConversationId}
          initialSelectedDocIds={pendingDocIds}
          onConsumeInitialState={consumeResearchDeepLink}
          onGoToLibrary={() => navigateTo('documents')}
        />
      )}
    </AppShell>
  );
}

export default App;
