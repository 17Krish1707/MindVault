import { useState, type ReactNode } from 'react';
import {
  FileText,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../api/auth';
import { BackendStatus } from '../BackendStatus';
import { BrandMark } from '../ui/BrandMark';

export type NavSection = 'dashboard' | 'documents' | 'research';

interface AppShellProps {
  user: AuthUser;
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onLogout: () => void;
  fullBleed?: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'dashboard', label: 'Overview', icon: Home },
  { id: 'documents', label: 'Library', icon: FileText },
  { id: 'research', label: 'Research', icon: MessageSquare },
];

function userInitials(email: string): string {
  const local = email.split('@')[0] || email;
  return local.slice(0, 2).toUpperCase();
}

export function AppShell({
  user,
  activeSection,
  onNavigate,
  onLogout,
  fullBleed = false,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelect = (section: NavSection) => {
    onNavigate(section);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#f3f1eb]">
      <div className="flex h-16 items-center justify-between border-b border-[#e5e1d8] px-4">
        <BrandMark />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-[#757067] hover:bg-[#e7e3da] hover:text-[#181715] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                isActive
                  ? 'bg-white font-medium text-[#1d4a3d] shadow-xs ring-1 ring-[#e5e1d8]'
                  : 'font-medium text-[#4e4a43] hover:bg-[#eae7df] hover:text-[#181715]'
              }`}
            >
              <Icon
                className={`h-[17px] w-[17px] shrink-0 transition ${
                  isActive
                    ? 'text-[#1d4a3d]'
                    : 'text-[#757067] group-hover:text-[#181715]'
                }`}
                strokeWidth={1.85}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-[#e5e1d8] px-4 py-3.5">
        <BackendStatus compact />

        <div className="flex items-center justify-between gap-2 rounded-lg bg-white p-2 ring-1 ring-[#e5e1d8]">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#1d4a3d] text-[11px] font-semibold text-white">
              {userInitials(user.email)}
            </div>
            <span
              className="truncate text-xs font-medium text-[#181715]"
              title={user.email}
            >
              {user.email}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Log out"
            aria-label="Log out"
            className="rounded-md p-1.5 text-[#757067] transition hover:bg-rose-50 hover:text-rose-700"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection);

  return (
    <div className="min-h-screen bg-[#f9f8f5] text-[#181715] lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden w-[236px] shrink-0 border-r border-[#e5e1d8] lg:fixed lg:inset-y-0 lg:left-0 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="mv-backdrop-enter fixed inset-0 bg-[#181715]/35 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-[#e5e1d8] bg-[#f3f1eb] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-[236px]">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#e5e1d8] bg-[#f9f8f5]/95 px-4 backdrop-blur-xs sm:px-6 lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-[#d3cdc0] bg-white p-1.5 text-[#4e4a43] hover:bg-[#f3f1eb]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandMark />
          </div>
          <span className="text-xs font-medium text-[#757067]">
            {currentNav?.label}
          </span>
        </header>

        <main
          className={
            fullBleed
              ? 'w-full flex-1'
              : 'mv-ambient-canvas mx-auto w-full max-w-[1200px] flex-1 px-5 py-8 sm:px-8 lg:px-10 lg:py-10'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
