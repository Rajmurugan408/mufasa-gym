import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import type { MemberDirectoryRow } from '../../types/gym.ts';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { buildWhatsAppReminderUrl, formatDateIST, formatINR } from '../../lib/gymLogic.ts';
import { EmptyState, MembershipStatusLabel, PageSkeleton } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

interface ExpiryPayload {
  expiringToday: MemberDirectoryRow[];
  within3Days: MemberDirectoryRow[];
  within7Days: MemberDirectoryRow[];
  within15Days: MemberDirectoryRow[];
  expired: MemberDirectoryRow[];
  pendingPayments: MemberDirectoryRow[];
  reminderTemplate: string;
  gymName: string;
}

const TABS = [
  { key: 'expiringToday', label: 'Expiring Today' },
  { key: 'within3Days', label: 'Within 3 Days' },
  { key: 'within7Days', label: 'Within 7 Days' },
  { key: 'within15Days', label: 'Within 15 Days' },
  { key: 'expired', label: 'Already Expired' },
  { key: 'pendingPayments', label: 'Pending Payments' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export default function ExpiryPage() {
  const { toast } = useToast();
  const [data, setData] = useState<ExpiryPayload | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('within7Days');

  const load = useCallback(async () => {
    setLoading(true);
    setDataError(null);
    try {
      const res = await apiRequest<ExpiryPayload>('/api/admin/expiry');
      setData(res);
    } catch (err) {
      setData(null);
      setDataError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load expiry lists');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || dataError || !data) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={2} />
        {dataError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{dataError}</p>
            <button
              type="button"
              onClick={load}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        <PageSkeleton rows={3} />
      </div>
    );
  }

  const list = data[activeTab];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#151518] border border-white/[0.08] w-fit">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? 'bg-[#8B5CF6] text-white'
                : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            {tab.label}
            <span className="ml-1.5 font-mono tabular-nums opacity-80">{data[tab.key].length}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={`No members in "${TABS.find((t) => t.key === activeTab)?.label}"`}
          description="Upcoming renewals and outstanding balances appear here automatically with one-click WhatsApp reminders."
        />
      ) : (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[720px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[#A1A1AA] font-medium">
                <th className="py-3 px-4">Member ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Mobile</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Expiry Date</th>
                <th className="py-3 px-4 text-right">
                  {activeTab === 'pendingPayments' ? 'Balance Due' : 'Days'}
                </th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Reminder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {list.map((m) => {
                const waUrl = buildWhatsAppReminderUrl(m.whatsappNumber, data.reminderTemplate, {
                  memberName: m.fullName,
                  expiryDate: formatDateIST(m.expiryDate),
                  gymName: data.gymName,
                });
                return (
                  <tr key={m.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-[#A78BFA] tabular-nums">{m.memberCode}</td>
                    <td className="py-3 px-4 font-medium text-white">
                      <Link to={`/admin/members/${m.id}`} className="hover:text-[#A78BFA]">
                        {m.fullName}
                      </Link>
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-300 tabular-nums">{m.mobileNumber}</td>
                    <td className="py-3 px-4 text-zinc-300">{m.planName}</td>
                    <td className="py-3 px-4 text-zinc-300 tabular-nums">{formatDateIST(m.expiryDate)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-400">
                      {activeTab === 'pendingPayments'
                        ? formatINR(m.pendingBalance)
                        : m.remainingDays === null
                          ? '—'
                          : m.remainingDays < 0
                            ? `${Math.abs(m.remainingDays)}d overdue`
                            : m.remainingDays === 0
                              ? 'Today'
                              : `${m.remainingDays}d left`}
                    </td>
                    <td className="py-3 px-4">
                      <MembershipStatusLabel status={m.membershipStatus} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white font-medium transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
