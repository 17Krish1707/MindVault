import { useState, type ReactNode } from 'react';
import {
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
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
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Overview & recent activity',
    icon: LayoutDashboard,
  },
  {
    id: 'documents',
    label: 'Documents',
    description: 'PDF library & uploads',
    icon: FileText,
  },
  {
    id: 'research',
    label: 'Research Studio',
    description: 'Grounded Q&A & sources',
    icon: MessageSquareText,
  },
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
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelect = (section: NavSection) => {
    onNavigate(section);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-[#e4e4e0] px-4">
        <BrandMark />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
        <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Workspace
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition ${
                isActive
                  ? 'bg-[#eef2ff] text-[#3730a3]'
                  : 'text-zinc-600 hover:bg-[#f3f3f0] hover:text-zinc-900'
              }`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 ${
                  isActive
                    ? 'text-[#3730a3]'
                    : 'text-zinc-400 group-hover:text-zinc-600'
                }`}
                strokeWidth={1.85}
              />
              <span className="truncate text-sm font-medium">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-[#e4e4e0] p-3">
        <BackendStatus compact />

        <div className="flex items-center gap-2.5 rounded-lg border border-[#e4e4e0] bg-white p-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-900 text-xs font-semibold text-white">
            {userInitials(user.email)}
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="truncate text-xs font-medium text-zinc-900"
              title={user.email}
            >
              {user.email}
            </div>
            <div className="text-[11px] text-zinc-500">Researcher</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-md p-1.5 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-700"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection);

  return (
    <div className="min-h-screen bg-[#f8f8f6] text-zinc-900 lg:flex">
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#e4e4e0] bg-white lg:fixed lg:inset-y-0 lg:left-0 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile overlay drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-zinc-900/30 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-[#e4e4e0] bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#e4e4e0] bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-[#e4e4e0] p-1.5 text-zinc-600 hover:bg-zinc-100"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandMark />
          </div>
          <span className="text-xs font-medium text-zinc-500">
            {currentNav?.label}
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
