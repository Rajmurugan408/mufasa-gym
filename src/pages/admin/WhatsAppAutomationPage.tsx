import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  FileText,
  History,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  Play,
  Settings,
} from 'lucide-react';
import type {
  WhatsAppMessageLog,
  WhatsAppMessagingMode,
  WhatsAppOverviewPayload,
  WhatsAppTemplate,
} from '../../types/gym.ts';
import type { AdminOutletContext } from '../../components/AdminLayout.tsx';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatDateIST, formatINR } from '../../lib/gymLogic.ts';
import { PageSkeleton } from '../../components/BrandUI.tsx';
import { WhatsAppConnectionCard } from '../../components/whatsapp/WhatsAppConnectionCard.tsx';
import { WhatsAppManualModePanel } from '../../components/whatsapp/WhatsAppManualModePanel.tsx';
import { WhatsAppTemplatesTab } from '../../components/whatsapp/WhatsAppTemplatesTab.tsx';
import { WhatsAppSettingsTab } from '../../components/whatsapp/WhatsAppSettingsTab.tsx';
import { WhatsAppHistoryTab } from '../../components/whatsapp/WhatsAppHistoryTab.tsx';
import { useToast } from '../../context/ToastContext.tsx';

type TabKey = 'overview' | 'connect' | 'templates' | 'settings' | 'history';

const TABS: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'connect', label: 'Connect WhatsApp', icon: MessageCircle },
  { key: 'templates', label: 'Message Templates', icon: FileText },
  { key: 'settings', label: 'Automation Settings', icon: Settings },
  { key: 'history', label: 'Message History', icon: History },
];

export default function WhatsAppAutomationPage() {
  const { realtimeTick } = useOutletContext<AdminOutletContext>();
  const { toast } = useToast();

  const [tab, setTab] = useState<TabKey>('overview');
  const [overview, setOverview] = useState<WhatsAppOverviewPayload | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [messages, setMessages] = useState<WhatsAppMessageLog[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [runningQueue, setRunningQueue] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const ov = await apiRequest<WhatsAppOverviewPayload>('/api/admin/whatsapp/overview');
      setOverview(ov);
    } catch (err) {
      setOverview(null);
      setOverviewError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load overview');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const tpl = await apiRequest<{ templates: WhatsAppTemplate[] }>('/api/admin/whatsapp/templates');
      setTemplates(tpl.templates);
    } catch {
      setTemplates([]);
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const loadMessages = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const msg = await apiRequest<{ messages: WhatsAppMessageLog[] }>('/api/admin/whatsapp/messages');
      setMessages(msg.messages);
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    void Promise.all([loadOverview(), loadTemplates(), loadMessages()]);
  }, [loadOverview, loadTemplates, loadMessages]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, realtimeTick]);

  const handleRunQueue = async () => {
    setRunningQueue(true);
    try {
      const res = await apiRequest<{
        sent: number;
        failed: number;
        cancelled: number;
        skippedReason?: string;
      }>('/api/admin/whatsapp/process-queue', { method: 'POST' });
      if (res.skippedReason) {
        toast('info', 'Queue checked', res.skippedReason);
      } else {
        toast(
          'success',
          'Queue processed',
          `Sent: ${res.sent} · Failed: ${res.failed} · Cancelled: ${res.cancelled}`,
        );
      }
      await loadAll();
    } catch (err) {
      toast('error', 'Queue run failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRunningQueue(false);
    }
  };

  const handleSwitchMode = async (mode: WhatsAppMessagingMode) => {
    setSwitchingMode(true);
    try {
      await apiRequest('/api/admin/whatsapp/mode', {
        method: 'PUT',
        body: JSON.stringify({ messagingMode: mode }),
      });
      toast(
        'success',
        mode === 'manual' ? 'Manual WhatsApp Mode activated' : 'Automatic Cloud API Mode selected',
        mode === 'manual'
          ? 'Use official wa.me links to send messages free without API credentials.'
          : 'Requires connected Meta Cloud API credentials and approved templates for live delivery.',
      );
      await loadAll();
    } catch (err) {
      toast('error', 'Could not switch mode', err instanceof Error ? err.message : undefined);
    } finally {
      setSwitchingMode(false);
    }
  };

  if (loadingOverview || overviewError || !overview) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={2} />
        {overviewError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{overviewError}</p>
            <button
              type="button"
              onClick={loadOverview}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )
        }
        <PageSkeleton rows={3} />
      </div>
    );
  }

  const { connection, envStatus, settings, stats, upcomingRemindersPreview } = overview;
  const activeMode: WhatsAppMessagingMode = settings.messagingMode || 'manual';

  const statCards = [
    {
      label: 'Connection Status',
      value:
        connection.status === 'connected'
          ? 'Connected'
          : connection.status === 'pending_verification'
            ? 'Pending'
            : connection.status === 'token_expired'
              ? 'Token Expired'
              : 'Not Connected',
      tone:
        connection.status === 'connected'
          ? 'text-emerald-400'
          : connection.status === 'pending_verification'
            ? 'text-amber-400'
            : 'text-zinc-300',
    },
    { label: 'Welcome Messages Sent', value: stats.welcomeSent, tone: 'text-[#A78BFA]' },
    { label: 'Fees Reminders Sent', value: stats.feesRemindersSent, tone: 'text-[#A78BFA]' },
    { label: 'Messages Delivered', value: stats.delivered, tone: 'text-emerald-400' },
    { label: 'Messages Read', value: stats.read, tone: 'text-sky-400' },
    { label: 'Failed Messages', value: stats.failed, tone: 'text-rose-400' },
    { label: 'Pending Messages', value: stats.pending, tone: 'text-zinc-300' },
    { label: "Today's Scheduled", value: stats.todaysScheduled, tone: 'text-amber-400' },
    { label: 'Manual Confirmed Sends', value: stats.manualConfirmed, tone: 'text-emerald-300' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white flex items-center gap-2.5">
            <MessageCircle className="w-5 h-5 text-emerald-400" />
            WhatsApp Automation
          </h2>
          <p className="text-xs text-[#A1A1AA] mt-1">
            {activeMode === 'manual'
              ? 'Manual WhatsApp Mode active (free wa.me links · no API credentials required)'
              : `Automatic Cloud API Mode · Asia/Kolkata timezone · Send time ${settings.sendTimeHHMM} IST`}
          </p>
        </div>
        {activeMode === 'automatic' && (
          <button
            type="button"
            onClick={handleRunQueue}
            disabled={runningQueue}
            className="h-9 px-3.5 rounded-lg bg-[#151518] hover:bg-[#1C1C21] border border-white/[0.08] text-xs font-medium text-zinc-200 inline-flex items-center gap-2 self-start sm:self-auto disabled:opacity-60"
          >
            {runningQueue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
            Process Due Queue Now
          </button>
        )}
      </div>

      {/* Prominent Mode Selector: Manual (wa.me) vs Automatic (Cloud API) */}
      <section
        aria-label="WhatsApp Messaging Mode"
        className="grid grid-cols-1 md:grid-cols-2 gap-3"
      >
        <button
          type="button"
          onClick={() => handleSwitchMode('manual')}
          disabled={switchingMode}
          className={`text-left rounded-xl border p-4 transition-colors ${
            activeMode === 'manual'
              ? 'bg-emerald-500/[0.08] border-emerald-500/50'
              : 'bg-[#151518] border-white/[0.08] hover:border-white/20'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-semibold text-white">
              1. Manual WhatsApp Mode
            </span>
            <span
              className={`text-[11px] font-medium ${
                activeMode === 'manual' ? 'text-emerald-400' : 'text-[#A1A1AA]'
              }`}
            >
              {activeMode === 'manual' ? 'Active' : 'Free · No API Needed'}
            </span>
          </div>
          <p className="text-xs text-[#A1A1AA] mt-1">
            Official <code className="text-zinc-200">wa.me</code> click-to-chat links with pre-filled
            welcome & fees reminders. Owner confirms each send manually.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleSwitchMode('automatic')}
          disabled={switchingMode}
          className={`text-left rounded-xl border p-4 transition-colors ${
            activeMode === 'automatic'
              ? 'bg-[#8B5CF6]/12 border-[#8B5CF6]/60'
              : 'bg-[#151518] border-white/[0.08] hover:border-white/20'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-sm font-semibold text-white">
              2. Automatic WhatsApp Cloud API Mode
            </span>
            <span
              className={`text-[11px] font-medium ${
                connection.status === 'connected'
                  ? 'text-emerald-400'
                  : activeMode === 'automatic'
                    ? 'text-[#C4B5FD]'
                    : 'text-[#A1A1AA]'
              }`}
            >
              {connection.status === 'connected'
                ? 'Connected'
                : activeMode === 'automatic'
                  ? 'Selected · Setup Pending'
                  : 'Official Meta API'}
            </span>
          </div>
          <p className="text-xs text-[#A1A1AA] mt-1">
            Official Meta Embedded Signup & Cloud API v21.0 for automatic welcome messages, due-date
            reminders, and real delivery/read webhooks.
          </p>
        </button>
      </section>

      {/* Responsive 5-Tab Bar */}
      <div
        role="tablist"
        aria-label="WhatsApp Automation Sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/[0.08]"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setTab(t.key)}
              className={`h-10 px-4 rounded-t-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? 'border-[#8B5CF6] text-white bg-[#8B5CF6]/10'
                  : 'border-transparent text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Overview */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {activeMode === 'manual' ? (
            <WhatsAppManualModePanel onLogged={loadAll} />
          ) : (
            <WhatsAppConnectionCard
              connection={connection}
              envStatus={envStatus}
              compact
              onUpdated={loadAll}
              onUseManualMode={() => void handleSwitchMode('manual')}
            />
          )}

          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4" aria-label="WhatsApp Statistics">
            {statCards.map((c) => (
              <div key={c.label} className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
                <p className="text-xs text-[#A1A1AA]">{c.label}</p>
                <p className={`mt-2 font-display text-2xl font-bold tabular-nums ${c.tone}`}>
                  {c.value}
                </p>
              </div>
            ))}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-white">
                  Upcoming Fees & Renewal Reminders
                </h3>
                <span className="text-xs text-[#A1A1AA] tabular-nums">
                  {stats.optedInMembers} opted in · {stats.optedOutMembers} opted out
                </span>
              </div>
              {upcomingRemindersPreview.length === 0 ? (
                <p className="text-xs text-[#A1A1AA] py-6">
                  No reminders scheduled in the next 30 days.
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06] text-xs">
                  {upcomingRemindersPreview.slice(0, 8).map((item, idx) => (
                    <div
                      key={`${item.memberId}-${item.offsetDays}-${idx}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/admin/members/${item.memberId}`}
                          className="text-white font-medium hover:text-[#A78BFA] truncate block"
                        >
                          {item.customerName}{' '}
                          <span className="font-mono text-[#A1A1AA]">{item.memberCode}</span>
                        </Link>
                        <p className="text-[#A1A1AA] tabular-nums">
                          {item.kind === 'fees_reminder'
                            ? `Fees due ${formatINR(item.amountDue)}`
                            : 'Renewal reminder'}{' '}
                          · Send {formatDateIST(item.scheduledDate)}
                        </p>
                      </div>
                      <span
                        className={
                          item.optedOut
                            ? 'text-rose-400'
                            : item.optedIn
                              ? 'text-emerald-400'
                              : 'text-zinc-500'
                        }
                      >
                        {item.optedOut ? 'Opted Out' : item.optedIn ? 'Ready' : 'No Consent'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-white">Recent Activity</h3>
                <button
                  type="button"
                  onClick={() => setTab('history')}
                  className="text-xs text-[#A78BFA] hover:text-white"
                >
                  View history
                </button>
              </div>
              {overview.recentLogs.length === 0 ? (
                <p className="text-xs text-[#A1A1AA] py-6">
                  No WhatsApp messages logged yet. Real delivery and read updates appear here from
                  Meta webhooks.
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06] text-xs">
                  {overview.recentLogs.slice(0, 8).map((l) => (
                    <div key={l.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-white font-medium truncate">{l.customerName}</p>
                        <p className="text-[#A1A1AA] capitalize truncate">
                          {l.messageType.replace('_', ' ')} · {l.recipientE164}
                        </p>
                      </div>
                      <span
                        className={`font-medium capitalize ${
                          l.deliveryStatus === 'delivered'
                            ? 'text-emerald-400'
                            : l.deliveryStatus === 'manual_confirmed'
                              ? 'text-emerald-300'
                              : l.deliveryStatus === 'read'
                                ? 'text-sky-400'
                                : l.deliveryStatus === 'failed'
                                  ? 'text-rose-400'
                                  : l.deliveryStatus === 'sent'
                                    ? 'text-[#A78BFA]'
                                    : 'text-amber-400'
                        }`}
                      >
                        {l.deliveryStatus === 'manual_confirmed'
                          ? 'Manual Confirmed'
                          : l.deliveryStatus}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Connect WhatsApp */}
      {tab === 'connect' && (
        <div className="space-y-6">
          <WhatsAppConnectionCard
            connection={connection}
            envStatus={envStatus}
            onUpdated={loadAll}
            onUseManualMode={() => {
              void handleSwitchMode('manual');
              setTab('overview');
            }}
          />
          <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-3 text-xs text-[#A1A1AA] leading-relaxed">
            <h3 className="font-display text-sm font-semibold text-white">
              Official Meta Cloud API Integration Notes
            </h3>
            <p>
              MUFSA GYM connects exclusively through the official{' '}
              <strong className="text-zinc-200">Meta WhatsApp Business Cloud API (v21.0)</strong> and{' '}
              <strong className="text-zinc-200">Embedded Signup</strong>. Unofficial WhatsApp Web
              QR scraping is never used, keeping your business phone number compliant and protected.
            </p>
            <p>
              All access tokens stay strictly on the server (encrypted with AES-256-GCM or read from
              environment secrets). Tokens are never exposed to browser storage, frontend code, or
              customers.
            </p>
          </div>
        </div>
      )}

      {/* Tab 3: Message Templates */}
      {tab === 'templates' && (
        <WhatsAppTemplatesTab
          templates={templates}
          ownerContactNumber={settings.ownerContactNumber}
          onUpdated={loadAll}
        />
      )}

      {/* Tab 4: Automation Settings */}
      {tab === 'settings' && (
        <WhatsAppSettingsTab settings={settings} onUpdated={loadAll} />
      )}

      {/* Tab 5: Message History */}
      {tab === 'history' && (
        <WhatsAppHistoryTab messages={messages} onUpdated={loadAll} />
      )}
    </div>
  );
}
