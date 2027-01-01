import { useState, type ReactNode } from 'react';
import {
  BookMarked,
  Compass,
  FolderOpen,
  LogOut,
  Menu,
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
  index: string;
  label: string;
  icon: typeof Compass;
}> = [
  { id: 'dashboard', index: '01', label: 'Overview', icon: Compass },
  { id: 'documents', index: '02', label: 'Archive', icon: FolderOpen },
  { id: 'research', index: '03', label: 'Research Desk', icon: BookMarked },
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
    <div className="flex h-full flex-col bg-[#efece3]">
      <div className="flex h-16 items-center justify-between border-b border-[#ddd7ca] px-5">
        <BrandMark />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded p-1 text-[#767066] hover:bg-[#e4dfd2] hover:text-[#161513] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-6" aria-label="Primary navigation">
        <div className="mv-kicker px-2.5 pb-3">Index</div>
        <div className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-3 px-2.5 py-2.5 text-left transition ${
                  isActive
                    ? 'text-[#161513]'
                    : 'text-[#5c584f] hover:text-[#161513]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute inset-y-1.5 left-0 w-[2px] bg-[#1e3f35]"
                    aria-hidden="true"
                  />
                )}
                <span className="font-mono text-[10px] text-[#767066]">
                  {item.index}
                </span>
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-[#1e3f35]'
                      : 'text-[#767066] group-hover:text-[#161513]'
                  }`}
                  strokeWidth={1.7}
                />
                <span
                  className={`text-[13px] ${
                    isActive ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <div className="space-y-3 border-t border-[#ddd7ca] px-5 py-4">
        <BackendStatus compact />

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] bg-[#161513] font-mono text-[10px] font-medium text-[#f6f3ec]">
              {userInitials(user.email)}
            </div>
            <div className="min-w-0">
              <div
                className="truncate text-xs font-medium text-[#161513]"
                title={user.email}
              >
                {user.email}
              </div>
              <div className="font-mono text-[9px] tracking-[0.08em] uppercase text-[#767066]">
                Member
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded p-1.5 text-[#767066] transition hover:bg-[#e4dfd2] hover:text-[#9b2c2c]"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection);

  return (
    <div className="min-h-screen bg-[#f6f3ec] text-[#161513] lg:flex">
      {/* Desktop integrated vellum sidebar */}
      <aside className="hidden w-[228px] shrink-0 border-r border-[#ddd7ca] lg:fixed lg:inset-y-0 lg:left-0 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-[#161513]/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-[#ddd7ca] bg-[#efece3] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-[228px]">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#ddd7ca] bg-[#f6f3ec]/95 px-4 backdrop-blur-xs sm:px-6 lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-[2px] border border-[#c4bba8] p-1.5 text-[#4a463f] hover:bg-[#efece3]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandMark />
          </div>
          <span className="mv-kicker">{currentNav?.label}</span>
        </header>

        <main
          className={
            fullBleed
              ? 'w-full flex-1'
              : 'mx-auto w-full max-w-[1260px] flex-1 px-5 py-8 sm:px-8 lg:px-12 lg:py-12'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
