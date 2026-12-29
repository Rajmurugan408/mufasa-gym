import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  UserPlus,
  ClipboardList,
  CreditCard,
  CalendarCheck,
  FileSpreadsheet,
  QrCode,
  Cake,
} from 'lucide-react';
import type { DashboardSummary, WhatsAppOverviewPayload } from '../../types/gym.ts';
import type { AdminOutletContext } from '../../components/AdminLayout.tsx';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatDateIST, formatINR } from '../../lib/gymLogic.ts';
import { exportFullWorkbook } from '../../lib/exports.ts';
import { PageSkeleton, RegistrationStatusLabel } from '../../components/BrandUI.tsx';
import { WhatsAppConnectionCard } from '../../components/whatsapp/WhatsAppConnectionCard.tsx';
import { useToast } from '../../context/ToastContext.tsx';

const CHART_COLORS = ['#8B5CF6', '#6D28D9', '#A78BFA', '#4C1D95', '#C4B5FD'];

export default function DashboardPage() {
  const { realtimeTick } = useOutletContext<AdminOutletContext>();
  const { toast } = useToast();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [waOverview, setWaOverview] = useState<WhatsAppOverviewPayload | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [loadingWa, setLoadingWa] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoadingDashboard(true);
    setDataError(null);
    try {
      const res = await apiRequest<DashboardSummary>('/api/admin/dashboard');
      setData(res);
    } catch (err) {
      setData(null);
      setDataError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load dashboard');
    } finally {
      setLoadingDashboard(false);
    }
  }, []);

  const loadWhatsApp = useCallback(async () => {
    setLoadingWa(true);
    setWaError(null);
    try {
      const wa = await apiRequest<WhatsAppOverviewPayload>('/api/admin/whatsapp/overview');
      setWaOverview(wa);
    } catch (err) {
      setWaOverview(null);
      setWaError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load WhatsApp overview');
    } finally {
      setLoadingWa(false);
    }
  }, []);

  const load = useCallback(async () => {
    // Dashboard metrics and WhatsApp overview load independently.
    // A WhatsApp failure must never block dashboard metrics.
    void Promise.all([loadDashboard(), loadWhatsApp()]);
  }, [loadDashboard, loadWhatsApp]);

  useEffect(() => {
    void load();
  }, [load, realtimeTick]);

  const handleQuickExport = async () => {
    setExporting(true);
    try {
      const snapshot = await apiRequest<Parameters<typeof exportFullWorkbook>[0]>(
        '/api/admin/reports/snapshot',
      );
      exportFullWorkbook(snapshot);
      toast('success', 'Excel workbook downloaded');
    } catch {
      toast('error', 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const dashboardReady = loadingDashboard === false && dataError === null && data !== null;

  if (!dashboardReady) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          {dataError ? <p role="alert" className="text-sm text-rose-400">{dataError}</p> : <PageSkeleton rows={1} />}
          {dataError && (
            <button
              type="button"
              onClick={loadDashboard}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          )}
        </div>
        {!dataError && <PageSkeleton rows={4} />}
      </div>
    );
  }

  const { stats, charts } = data;

  const statCards = [
    { label: 'Total Members', value: stats.totalMembers },
    { label: 'Active Members', value: stats.activeMembers, tone: 'text-emerald-400' },
    { label: 'Expired Members', value: stats.expiredMembers, tone: 'text-rose-400' },
    { label: 'Pending Registrations', value: stats.pendingRegistrations, tone: 'text-amber-400' },
    { label: 'New This Month', value: stats.newMembersThisMonth },
    { label: "Today's Attendance", value: stats.todayAttendance },
    { label: 'Currently Inside Gym', value: stats.currentlyInsideGym, tone: 'text-[#A78BFA]' },
    { label: 'Expiring Soon (7d)', value: stats.expiringSoonCount, tone: 'text-amber-400' },
    { label: 'Monthly Revenue', value: formatINR(stats.monthlyRevenue), tone: 'text-white' },
    { label: "Today's Collection", value: formatINR(stats.todayCollection), tone: 'text-emerald-400' },
    { label: 'Pending Payments', value: formatINR(stats.totalPendingPayments), tone: 'text-rose-400' },
  ];

  const quickActions = [
    { label: 'Add Member', to: '/admin/add-member', icon: UserPlus },
    { label: 'Approve Registration', to: '/admin/registrations', icon: ClipboardList },
    { label: 'Record Payment', to: '/admin/payments', icon: CreditCard },
    { label: 'Mark Attendance', to: '/admin/attendance', icon: CalendarCheck },
    { label: 'Generate QR Code', to: '/admin/qrcode', icon: QrCode },
  ];

  return (
    <div className="space-y-6">
      {/* Quick Actions Strip */}
      <div className="flex flex-wrap items-center gap-2.5">
        {quickActions.map((qa) => {
          const Icon = qa.icon;
          return (
            <Link
              key={qa.label}
              to={qa.to}
              className="inline-flex items-center gap-2 h-10 px-3.5 rounded-lg bg-[#151518] hover:bg-[#1C1C21] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
            >
              <Icon className="w-3.5 h-3.5 text-[#8B5CF6]" />
              {qa.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={handleQuickExport}
          disabled={exporting}
          className="inline-flex items-center gap-2 h-10 px-3.5 rounded-lg bg-[#151518] hover:bg-[#1C1C21] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap disabled:opacity-60"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#8B5CF6]" />
          {exporting ? 'Exporting...' : 'Download Excel'}
        </button>
      </div>

      {/* WhatsApp Business Connection Card — loads independently, never blocks dashboard */}
      {loadingWa ? (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <PageSkeleton rows={1} />
        </div>
      ) : waOverview ? (
        <WhatsAppConnectionCard
          connection={waOverview.connection}
          envStatus={waOverview.envStatus}
          compact
          onUpdated={load}
        />
      ) : waError ? (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-white">WhatsApp Overview</p>
              <p className="text-xs text-rose-400 mt-1">{waError}</p>
            </div>
            <button
              type="button"
              onClick={loadWhatsApp}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {/* Real Database Statistics Grid */}
      <section aria-label="Dashboard statistics" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl bg-[#151518] border border-white/[0.08] p-5"
          >
            <p className="text-xs text-[#A1A1AA]">{card.label}</p>
            <p className={`mt-2 font-display text-2xl font-bold tabular-nums ${card.tone || 'text-white'}`}>
              {card.value}
            </p>
          </div>
        ))}
      </section>

      {/* Charts Row 1 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Monthly Revenue (₹)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.monthlyRevenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="month" stroke="#A1A1AA" fontSize={12} />
                <YAxis stroke="#A1A1AA" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D0D10',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  stroke="#8B5CF6"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#8B5CF6' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Membership Growth
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.membershipGrowth}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="month" stroke="#A1A1AA" fontSize={12} />
                <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D0D10',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="members"
                  stroke="#A78BFA"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#A78BFA' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Charts Row 2 */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Daily Attendance (Last 7 Days)
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.dailyAttendance}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="day" stroke="#A1A1AA" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D0D10',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                />
                <Bar dataKey="checkIns" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Membership Plan Distribution
          </h2>
          {charts.planDistribution.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-[#A1A1AA]">
              No active member plans recorded yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts.planDistribution}
                    dataKey="count"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {charts.planDistribution.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D0D10',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      color: '#fff',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Payment Method Distribution
          </h2>
          {charts.paymentMethodDistribution.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-[#A1A1AA]">
              No payments collected yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.paymentMethodDistribution} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis type="number" stroke="#A1A1AA" fontSize={11} />
                  <YAxis type="category" dataKey="method" stroke="#A1A1AA" fontSize={11} width={85} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D0D10',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      color: '#fff',
                    }}
                  />
                  <Bar dataKey="amount" fill="#6D28D9" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Operational Lists */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-white">Recent Registrations</h2>
            <Link to="/admin/registrations" className="text-xs text-[#A78BFA] hover:text-white">
              View all
            </Link>
          </div>
          {data.recentRegistrations.length === 0 ? (
            <p className="text-xs text-[#A1A1AA] py-6">
              No registrations submitted yet. Share your QR code to start receiving customer signups.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.recentRegistrations.map((reg) => (
                <div key={reg.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{reg.fullName}</p>
                    <p className="text-xs text-[#A1A1AA] tabular-nums">
                      {reg.registrationCode} · {reg.preferredPlanName} · {formatDateIST(reg.submittedAt)}
                    </p>
                  </div>
                  <RegistrationStatusLabel status={reg.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-white">Recent Payments</h2>
            <Link to="/admin/payments" className="text-xs text-[#A78BFA] hover:text-white">
              View all
            </Link>
          </div>
          {data.recentPayments.length === 0 ? (
            <p className="text-xs text-[#A1A1AA] py-6">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.recentPayments.map((pay) => (
                <div key={pay.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{pay.memberName}</p>
                    <p className="text-xs text-[#A1A1AA] tabular-nums">
                      {pay.receiptNumber} · {pay.paymentMethod} · {formatDateIST(pay.paymentDate)}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                    {formatINR(pay.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-white">Upcoming Expirations</h2>
            <Link to="/admin/expiry" className="text-xs text-[#A78BFA] hover:text-white">
              View all
            </Link>
          </div>
          {data.upcomingExpirations.length === 0 ? (
            <p className="text-xs text-[#A1A1AA] py-6">No memberships expiring in the next 15 days.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.upcomingExpirations.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/admin/members/${m.id}`}
                      className="text-sm font-medium text-white hover:text-[#A78BFA] truncate block"
                    >
                      {m.fullName}
                    </Link>
                    <p className="text-xs text-[#A1A1AA] tabular-nums">
                      {m.memberCode} · Expires {formatDateIST(m.expiryDate)}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-amber-400 tabular-nums whitespace-nowrap">
                    {m.remainingDays === 0 ? 'Today' : `${m.remainingDays}d left`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-6">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-semibold text-white">Pending Payment Alerts</h2>
              <Link to="/admin/expiry" className="text-xs text-[#A78BFA] hover:text-white">
                Collect
              </Link>
            </div>
            {data.pendingPaymentAlerts.length === 0 ? (
              <p className="text-xs text-[#A1A1AA] py-3">All active memberships are fully paid.</p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data.pendingPaymentAlerts.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-sm text-white truncate">
                      {m.fullName} <span className="text-xs text-[#A1A1AA]">· {m.memberCode}</span>
                    </span>
                    <span className="font-mono text-xs font-semibold text-rose-400 tabular-nums">
                      {formatINR(m.pendingBalance)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-white/[0.08]">
            <h2 className="font-display text-sm font-semibold text-white flex items-center gap-2 mb-3">
              <Cake className="w-4 h-4 text-[#8B5CF6]" />
              Today&apos;s Birthdays
            </h2>
            {data.todaysBirthdays.length === 0 ? (
              <p className="text-xs text-[#A1A1AA]">No member birthdays today.</p>
            ) : (
              <div className="space-y-1.5">
                {data.todaysBirthdays.map((m) => (
                  <p key={m.id} className="text-sm text-zinc-200">
                    {m.fullName} · {m.memberCode}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
