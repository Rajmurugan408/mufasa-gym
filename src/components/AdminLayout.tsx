import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  UserPlus,
  Users,
  CalendarCheck,
  CreditCard,
  Clock,
  FileSpreadsheet,
  QrCode,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Layers,
  MessageCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { apiRequest } from '../lib/api.ts';


interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass?: string;
  end?: boolean;
  badgeKey?: 'pending';
}

const NAV_ITEMS: NavItem[] = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/registrations', label: 'New Registrations', icon: ClipboardList, badgeKey: 'pending' },
  { to: '/admin/add-member', label: 'Add Member', icon: UserPlus },
  { to: '/admin/members', label: 'All Members', icon: Users },
  { to: '/admin/attendance', label: 'Attendance', icon: CalendarCheck },
  { to: '/admin/plans', label: 'Membership Plans', icon: Layers },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard },
  { to: '/admin/expiry', label: 'Expiring Memberships', icon: Clock },
  { to: '/admin/whatsapp', label: 'WhatsApp Automation', icon: MessageCircle, iconClass: 'text-emerald-400' },
  { to: '/admin/reports', label: 'Reports', icon: FileSpreadsheet },
  { to: '/admin/qrcode', label: 'Registration QR Code', icon: QrCode },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

export interface AdminOutletContext {
  pendingCount: number;
  realtimeTick: number;
  refreshPendingCount: () => Promise<void>;
}

export default function AdminLayout() {
  const { admin, loading, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [realtimeTick, setRealtimeTick] = useState(0);

  const pendingVersion = React.useRef<string | null>(null);
  const [pendingKnown, setPendingKnown] = useState(false);
  const refreshPendingCount = useCallback(async () => {
    if (!admin) return;
    try {
      const summary = await apiRequest<{ count: number; latest: string | null }>('/api/admin/pending-summary');
      const version = JSON.stringify([summary.count, summary.latest]);
      if (pendingVersion.current !== null && pendingVersion.current !== version) {
        setRealtimeTick(t => t + 1);
      }
      pendingVersion.current = version;
      setPendingCount(summary.count);
      setPendingKnown(true);
    } catch {
      setPendingKnown(false);
    }
  }, [admin]);

  useEffect(() => {
    if (!admin) return;
    void refreshPendingCount();
    // Serverless instances don't share SSE connections.
    const check = () => {
      if (document.visibilityState === 'visible') void refreshPendingCount();
    };
    const timer = window.setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [admin, refreshPendingCount, location.pathname]);

  // Live SSE connection for instant notifications when customers submit registrations
  useEffect(() => {
    if (!admin) return;
    const es = new EventSource('/api/events', { withCredentials: true });
    es.addEventListener('update', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          type: string;
          payload: { registrationCode?: string };
        };
        if (data.type === 'registration.created') {
          toast(
            'info',
            'New registration received',
            data.payload.registrationCode
              ? `Reference ${data.payload.registrationCode} is awaiting approval.`
              : 'Open New Registrations to review.',
          );
        }
        setRealtimeTick((t) => t + 1);
        void refreshPendingCount();
      } catch {
        // ignore parse error
      }
    });
    return () => {
      es.close();
    };
  }, [admin, toast, refreshPendingCount]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080808] flex items-center justify-center text-sm text-[#A1A1AA]">
        Loading workspace...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  const handleLogout = async () => {
    await logout();
    toast('info', 'Signed out');
    navigate('/login', { replace: true });
  };

  const currentNav = NAV_ITEMS.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
  );
  const pageTitle = currentNav?.label || 'Member Profile';

  return (
    <div className="min-h-screen bg-[#080808] text-white flex">
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-50 h-screen bg-[#0D0D10] border-r border-white/[0.08] flex flex-col transition-all duration-200 shrink-0 ${
          collapsed ? 'w-[72px]' : 'w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/[0.08]">
          {!collapsed && (
            <Link
              to="/admin"
              className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap truncate"
            >
              MUFSA GYM
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#A1A1AA] hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1" aria-label="Admin Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 h-10 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#8B5CF6]/15 text-white'
                      : 'text-[#A1A1AA] hover:text-white hover:bg-white/[0.05]'
                  }`
                }
              >
                <Icon className={`w-4 h-4 shrink-0 ${item.iconClass || 'text-[#8B5CF6]'}`} />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {!collapsed && item.badgeKey === 'pending' && pendingKnown && pendingCount > 0 && (
                  <span className="text-xs font-mono font-semibold text-amber-400 tabular-nums">
                    {pendingKnown ? pendingCount : '—'}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.08] space-y-2">
          {!collapsed && (
            <div className="px-2 py-1">
              <p className="text-xs font-medium text-white truncate">{admin.fullName}</p>
              <p className="text-xs text-[#A1A1AA] truncate">{admin.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 h-10 px-3 rounded-lg text-sm font-medium text-[#A1A1AA] hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-30 h-16 bg-[#080808]/95 backdrop-blur-md border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-zinc-200 hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg font-semibold text-white truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/admin/registrations"
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/[0.05] transition-colors whitespace-nowrap"
            >
              Pending
              <span className="font-mono font-semibold text-[#A78BFA] tabular-nums">
                {pendingKnown ? pendingCount : '—'}
              </span>
            </Link>
            <Link
              to="/admin/add-member"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Member
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet
            context={{
              pendingCount,
              realtimeTick,
              refreshPendingCount,
            } satisfies AdminOutletContext}
          />
        </main>
      </div>
    </div>
  );
}
