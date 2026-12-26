import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Search,
  User,
  X,
} from 'lucide-react';
import type { WhatsAppManualRecipient } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatDateIST, formatINR } from '../../lib/gymLogic.ts';
import { buildWhatsAppManualLink } from '../../lib/whatsappLogic.ts';
import { inputClass, textareaClass } from '../BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

interface ComposerState {
  recipient: WhatsAppManualRecipient;
  messageType: 'welcome' | 'fees_reminder' | 'renewal_reminder';
  text: string;
  openedOnce: boolean;
}

interface Props {
  onLogged: () => Promise<void> | void;
}

export function WhatsAppManualModePanel({ onLogged }: Props) {
  const { toast } = useToast();
  const [recipients, setRecipients] = useState<WhatsAppManualRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [confirming, setConfirming] = useState(false);

  const loadRecipients = useCallback(async () => {
    try {
      const res = await apiRequest<{ recipients: WhatsAppManualRecipient[] }>(
        '/api/admin/whatsapp/manual-recipients',
      );
      setRecipients(res.recipients);
    } catch {
      toast('error', 'Failed to load members for Manual WhatsApp Mode');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadRecipients();
  }, [loadRecipients]);

  const filtered = recipients.filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${r.customerName} ${r.memberCode} ${r.whatsappNumberE164} ${r.planName}`
      .toLowerCase()
      .includes(q);
  });

  const openComposer = (
    recipient: WhatsAppManualRecipient,
    kind: 'welcome' | 'reminder',
  ) => {
    const messageType = kind === 'welcome' ? 'welcome' : recipient.reminderKind;
    const text = kind === 'welcome' ? recipient.welcomeMessage : recipient.reminderMessage;
    setComposer({ recipient, messageType, text, openedOnce: false });
  };

  const liveWaLink = composer
    ? buildWhatsAppManualLink(composer.recipient.whatsappNumberE164, composer.text)
    : null;

  const handleCopyText = async () => {
    if (!composer) return;
    try {
      await navigator.clipboard.writeText(composer.text);
      toast('success', 'Prepared message copied');
    } catch {
      toast('error', 'Could not copy message');
    }
  };

  const handleConfirmSent = async () => {
    if (!composer) return;
    setConfirming(true);
    try {
      await apiRequest('/api/admin/whatsapp/manual-log', {
        method: 'POST',
        body: JSON.stringify({
          memberId: composer.recipient.memberId,
          messageType: composer.messageType,
          messagePreview: composer.text,
        }),
      });
      toast(
        'success',
        'Manual send logged',
        `Recorded as Manual Confirmed for ${composer.recipient.customerName}.`,
      );
      setComposer(null);
      await loadRecipients();
      await onLogged();
    } catch (err) {
      toast('error', 'Could not record manual send', err instanceof Error ? err.message : undefined);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-emerald-500/[0.06] border border-emerald-500/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-emerald-400" />
            Manual WhatsApp Mode (Free · Official wa.me Click-to-Chat)
          </h3>
          <p className="text-xs text-zinc-300 leading-relaxed max-w-2xl">
            Works immediately without Meta API credentials or messaging fees. Messages open in your
            WhatsApp app with customer name, membership amount, and due date pre-filled. Nothing is
            marked sent until you press send in WhatsApp and confirm manually below.
          </p>
        </div>
        <span className="text-[11px] font-medium text-emerald-300 whitespace-nowrap shrink-0">
          {recipients.length} active member{recipients.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search member by name, Member ID, WhatsApp number, or plan..."
          className={`${inputClass} pl-9`}
        />
      </div>

      <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#A1A1AA] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading member WhatsApp links...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#A1A1AA]">
            No matching active members found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-[#0D0D10] text-[#A1A1AA] border-b border-white/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">WhatsApp</th>
                  <th className="px-4 py-3 font-medium">Plan & Fees</th>
                  <th className="px-4 py-3 font-medium">Balance</th>
                  <th className="px-4 py-3 font-medium">Due / Expiry</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Manual Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((r) => (
                  <tr key={r.memberId} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <Link
                        to={`/admin/members/${r.memberId}`}
                        className="font-medium text-white hover:text-[#A78BFA] inline-flex items-center gap-1.5"
                      >
                        <User className="w-3.5 h-3.5 text-[#A1A1AA]" />
                        {r.customerName}
                      </Link>
                      <p className="font-mono text-[11px] text-[#A1A1AA]">{r.memberCode}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-200 tabular-nums">
                      {r.whatsappNumberE164 || '—'}
                    </td>
                    <td className="px-4 py-3 text-zinc-300 tabular-nums">
                      {r.planName} · {formatINR(r.totalFees)}
                    </td>
                    <td
                      className={`px-4 py-3 font-medium tabular-nums ${
                        r.pendingBalance > 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {r.pendingBalance > 0 ? formatINR(r.pendingBalance) : 'Paid'}
                    </td>
                    <td className="px-4 py-3 text-zinc-300 tabular-nums">
                      {r.dueDate ? formatDateIST(r.dueDate) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {r.optedOut ? (
                        <span className="text-rose-400 font-medium">Opted Out</span>
                      ) : r.optedIn ? (
                        <span className="text-emerald-400">Opted In</span>
                      ) : (
                        <span className="text-zinc-400">No Consent</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openComposer(r, 'welcome')}
                          disabled={!r.welcomeWaLink}
                          className="h-8 px-3 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/35 text-[11px] font-medium text-[#C4B5FD] inline-flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Send Welcome Message
                        </button>
                        <button
                          type="button"
                          onClick={() => openComposer(r, 'reminder')}
                          disabled={!r.reminderWaLink}
                          className="h-8 px-3 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-[11px] font-medium text-emerald-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {r.reminderKind === 'fees_reminder'
                            ? 'Send Fees Reminder'
                            : 'Send Renewal Reminder'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual WhatsApp Message Composer Modal */}
      {composer && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-manual-composer-title"
        >
          <div className="w-full max-w-xl rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="wa-manual-composer-title" className="font-display text-lg font-semibold text-white">
                  {composer.messageType === 'welcome'
                    ? 'Manual Welcome Message'
                    : composer.messageType === 'fees_reminder'
                      ? 'Manual Fees Reminder'
                      : 'Manual Renewal Reminder'}
                </h3>
                <p className="text-xs text-[#A1A1AA] mt-0.5 tabular-nums">
                  To: {composer.recipient.customerName} ({composer.recipient.whatsappNumberE164})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposer(null)}
                aria-label="Close composer"
                className="text-[#A1A1AA] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {composer.recipient.optedOut && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                Warning: This customer has opted out of WhatsApp messages. Confirm consent before
                sending.
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2">
                <p className="text-[#A1A1AA]">Member</p>
                <p className="text-white font-medium truncate">{composer.recipient.customerName}</p>
              </div>
              <div className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2">
                <p className="text-[#A1A1AA]">Amount / Balance</p>
                <p className="text-white font-medium tabular-nums">
                  {formatINR(composer.recipient.totalFees)} /{' '}
                  <span className={composer.recipient.pendingBalance > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                    {formatINR(composer.recipient.pendingBalance)}
                  </span>
                </p>
              </div>
              <div className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2 col-span-2 sm:col-span-1">
                <p className="text-[#A1A1AA]">Due / Expiry</p>
                <p className="text-white font-medium tabular-nums">
                  {composer.recipient.dueDate ? formatDateIST(composer.recipient.dueDate) : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="wa-manual-text" className="text-xs font-medium text-zinc-200">
                  Prepared Message (editable before opening WhatsApp)
                </label>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="text-[11px] text-[#A78BFA] hover:text-white inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  Copy Text
                </button>
              </div>
              <textarea
                id="wa-manual-text"
                rows={10}
                value={composer.text}
                onChange={(e) => setComposer((c) => (c ? { ...c, text: e.target.value } : null))}
                className={`${textareaClass} text-xs leading-relaxed`}
              />
            </div>

            <div className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2.5 text-[11px] text-[#A1A1AA]">
              Step 1: Click <strong className="text-white">Open WhatsApp</strong> to launch official{' '}
              <code>wa.me</code> with this prepared message. Step 2: Press Send inside WhatsApp.
              Step 3: Return here and click{' '}
              <strong className="text-emerald-300">Confirm Sent Manually</strong> to log it in
              Message History.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => setComposer(null)}
                className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200"
              >
                Cancel
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {liveWaLink ? (
                  <a
                    href={liveWaLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      setComposer((c) => (c ? { ...c, openedOnce: true } : null))
                    }
                    className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open WhatsApp (wa.me)
                  </a>
                ) : (
                  <span className="text-xs text-rose-400">Invalid WhatsApp number</span>
                )}
                <button
                  type="button"
                  onClick={handleConfirmSent}
                  disabled={confirming || !composer.text.trim()}
                  className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {confirming ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  Confirm Sent Manually
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
