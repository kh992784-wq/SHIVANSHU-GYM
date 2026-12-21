import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken, setUnauthorizedHandler } from './lib/api';
import { formatDateLong } from './lib/format';
import { AttendanceView } from './components/AttendanceView';
import { LoginView } from './components/LoginView';
import { MembersView } from './components/MembersView';
import { OverviewView } from './components/OverviewView';
import { PaymentsView } from './components/PaymentsView';
import { PlansView } from './components/PlansView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ToastContainer } from './components/ui';
import type { AuthUser, NavSection, SessionMeta, ToastMessage } from './types';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}> = [
  { id: 'overview', label: 'Overview', title: 'Dashboard', icon: LayoutDashboard },
  { id: 'members', label: 'Members', title: 'Members', icon: Users },
  { id: 'plans', label: 'Membership Plans', title: 'Membership Plans', icon: ClipboardList },
  { id: 'attendance', label: 'Attendance', title: 'Attendance', icon: CheckSquare },
  { id: 'payments', label: 'Payments', title: 'Payments & Dues', icon: CreditCard },
  { id: 'reports', label: 'Reports', title: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', title: 'Settings', icon: Settings, adminOnly: true },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [meta, setMeta] = useState<SessionMeta | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [openAddMember, setOpenAddMember] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const clearSession = useCallback((showExpiredToast = false) => {
    setAuthToken(null);
    setUser(null);
    setMeta(null);
    setSelectedMemberId(null);
    setActiveNav('overview');
    if (showExpiredToast) {
      pushToast('info', 'Your session has expired. Please sign in again.');
    }
  }, [pushToast]);

  useEffect(() => {
    setUnauthorizedHandler(() => clearSession(true));
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  async function handleSignOut() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client session regardless
    }
    clearSession(false);
  }

  function handleNavigate(section: NavSection) {
    setActiveNav(section);
    setSelectedMemberId(null);
    setMobileMenuOpen(false);
  }

  function handleOpenMember(memberId: number) {
    setSelectedMemberId(memberId);
    setActiveNav('members');
    setMobileMenuOpen(false);
  }

  function handleQuickAddMember() {
    setSelectedMemberId(null);
    setOpenAddMember(true);
    setActiveNav('members');
  }

  if (!user || !meta) {
    return (
      <>
        <LoginView
          onSuccess={(authedUser, sessionMeta) => {
            setUser(authedUser);
            setMeta(sessionMeta);
            setActiveNav('overview');
            setSelectedMemberId(null);
          }}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'admin');
  const activeItem = NAV_ITEMS.find((i) => i.id === activeNav) ?? NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-200">
      {/* Brand header */}
      <div className="px-6 py-6 flex items-center justify-between border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
            SF
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight text-white truncate">
              {meta.gymName}
            </p>
            <p className="text-[11px] text-slate-400 truncate">Gym Management System</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation items */}
      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1" aria-label="Primary navigation">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account footer */}
      <div className="border-t border-slate-800 p-4">
        <div className="px-2 pb-3">
          <p className="text-sm font-semibold text-white truncate">{user.full_name}</p>
          <p className="text-xs text-slate-400 capitalize truncate">
            {user.role === 'admin' ? 'Administrator' : 'Reception Staff'} · {user.username}
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64 no-print">
        {SidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] z-50 shadow-xl">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-4 no-print">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 shrink-0"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold text-slate-900 tracking-tight truncate">
                  {activeItem.title}
                </h1>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  Welcome back, {user.full_name} · {formatDateLong(meta.todayIST)}
                </p>
              </div>
            </div>

            <div className="hidden sm:flex items-center gap-3 shrink-0">
              <div className="text-right">
                <p className="text-sm font-medium text-slate-900 whitespace-nowrap">
                  {user.role === 'admin' ? 'Admin Account' : 'Staff Account'}
                </p>
                <p className="text-[11px] text-slate-500 whitespace-nowrap">
                  INR (₹) · IST
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'overview' && (
            <OverviewView
              onNavigate={handleNavigate}
              onOpenMember={handleOpenMember}
              onQuickAddMember={handleQuickAddMember}
            />
          )}
          {activeNav === 'members' && (
            <MembersView
              currentUser={user}
              selectedMemberId={selectedMemberId}
              openAddOnMount={openAddMember}
              onSelectMember={setSelectedMemberId}
              onClearAddOnMount={() => setOpenAddMember(false)}
              onToast={pushToast}
            />
          )}
          {activeNav === 'plans' && <PlansView currentUser={user} onToast={pushToast} />}
          {activeNav === 'attendance' && (
            <AttendanceView onOpenMember={handleOpenMember} onToast={pushToast} />
          )}
          {activeNav === 'payments' && (
            <PaymentsView currentUser={user} onOpenMember={handleOpenMember} onToast={pushToast} />
          )}
          {activeNav === 'reports' && <ReportsView currentUser={user} onToast={pushToast} />}
          {activeNav === 'settings' && (
            <SettingsView
              currentUser={user}
              onGoHome={() => handleNavigate('overview')}
              onSettingsUpdated={(gymName, branchName) =>
                setMeta((prev) => (prev ? { ...prev, gymName, branchName } : prev))
              }
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
