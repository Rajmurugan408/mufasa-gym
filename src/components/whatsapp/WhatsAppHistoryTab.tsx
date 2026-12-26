import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Eye,
  Loader2,
  RotateCw,
  Search,
  Send,
  User,
  X,
} from 'lucide-react';
import type { WhatsAppMessageLog, WhatsAppMessageStatus } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatDateIST, formatTimeIST } from '../../lib/gymLogic.ts';
import { inputClass, selectClass } from '../BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

interface HistoryRow extends WhatsAppMessageLog {
  recordKind?: 'log' | 'queue';
}

const STATUS_CLASS: Record<WhatsAppMessageStatus, string> = {
  delivered: 'text-emerald-400',
  read: 'text-sky-400',
  scheduled: 'text-amber-400',
  failed: 'text-rose-400',
  pending: 'text-zinc-400',
  sent: 'text-[#A78BFA]',
  cancelled: 'text-zinc-500 line-through',
  manual_confirmed: 'text-emerald-300',
};

interface Props {
  messages: HistoryRow[];
  onUpdated: () => Promise<void>;
}

export function WhatsAppHistoryTab({ messages, onUpdated }: Props) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [selected, setSelected] = useState<HistoryRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = messages.filter((m) => {
    if (statusFilter !== 'ALL' && m.deliveryStatus !== statusFilter) return false;
    if (dateFilter) {
      const d1 = m.scheduledDate || '';
      const d2 = (m.sentAt || m.createdAt || '').slice(0, 10);
      if (d1 !== dateFilter && d2 !== dateFilter) return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${m.customerName} ${m.memberCode} ${m.recipientE164} ${m.messageType} ${m.messagePreview}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleRetry = async (row: HistoryRow) => {
    setBusyId(row.id);
    try {
      await apiRequest(`/api/admin/whatsapp/messages/${row.id}/retry`, { method: 'POST' });
      toast('info', 'Retry processed — check updated status');
      await onUpdated();
    } catch (err) {
      toast('error', 'Retry failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (row: HistoryRow) => {
    const queueId = row.queueId || row.id;
    setBusyId(row.id);
    try {
      await apiRequest(`/api/admin/whatsapp/messages/${queueId}/cancel`, { method: 'POST' });
      toast('info', 'Scheduled message cancelled');
      await onUpdated();
    } catch (err) {
      toast('error', 'Could not cancel message', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendNow = async (row: HistoryRow) => {
    if (!row.memberId) return;
    setBusyId(row.id);
    try {
      await apiRequest('/api/admin/whatsapp/reminders/send-now', {
        method: 'POST',
        body: JSON.stringify({ memberId: row.memberId }),
      });
      toast('info', 'Reminder dispatched via Meta Cloud API');
      await onUpdated();
    } catch (err) {
      toast('error', 'Could not send reminder', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer, Member ID, WhatsApp number..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          aria-label="Filter by delivery status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${selectClass} sm:w-44`}
        >
          <option value="ALL">All Statuses</option>
          <option value="delivered">Delivered</option>
          <option value="read">Read</option>
          <option value="sent">Sent</option>
          <option value="scheduled">Scheduled</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
          <option value="manual_confirmed">Manual Confirmed (wa.me)</option>
        </select>
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={`${inputClass} sm:w-44`}
        />
      </div>

      <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-[#0D0D10] text-[#A1A1AA] border-b border-white/[0.08]">
              <tr>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Member ID</th>
                <th className="px-4 py-3 font-medium">WhatsApp</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Preview</th>
                <th className="px-4 py-3 font-medium">Scheduled</th>
                <th className="px-4 py-3 font-medium">Sent</th>
                <th className="px-4 py-3 font-medium">Delivery</th>
                <th className="px-4 py-3 font-medium">Read</th>
                <th className="px-4 py-3 font-medium">Failure Reason</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-[#A1A1AA]">
                    No WhatsApp message logs found yet. Messages appear here automatically once
                    members opt in and automation runs.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const busy = busyId === row.id;
                  return (
                    <tr key={`${row.recordKind || 'log'}-${row.id}`} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 text-white font-medium">{row.customerName || '—'}</td>
                      <td className="px-4 py-3 font-mono text-[#A78BFA] tabular-nums">{row.memberCode || '—'}</td>
                      <td className="px-4 py-3 font-mono text-zinc-300 tabular-nums">{row.recipientE164}</td>
                      <td className="px-4 py-3 text-zinc-300 capitalize">
                        <div>{row.messageType.replace('_', ' ')}</div>
                        <div className="text-[10px] text-[#A1A1AA]">
                          {row.channel === 'manual_wa_me' || row.deliveryStatus === 'manual_confirmed'
                            ? 'Manual (wa.me)'
                            : 'Cloud API'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#A1A1AA] max-w-[200px] truncate">
                        {row.messagePreview.replace(/\s+/g, ' ')}
                      </td>
                      <td className="px-4 py-3 text-zinc-300 tabular-nums">
                        {row.scheduledDate ? formatDateIST(row.scheduledDate) : '—'}
                      </td>
                      <td className="px-4 py-3 text-zinc-300 tabular-nums">
                        {row.sentAt ? `${formatDateIST(row.sentAt)} ${formatTimeIST(row.sentAt)}` : '—'}
                      </td>
                      <td className={`px-4 py-3 font-medium capitalize ${STATUS_CLASS[row.deliveryStatus]}`}>
                        {row.deliveryStatus === 'manual_confirmed'
                          ? 'Manual Confirmed'
                          : row.deliveryStatus}
                      </td>
                      <td className="px-4 py-3 text-zinc-300">{row.readStatus}</td>
                      <td className="px-4 py-3 text-rose-300 max-w-[200px] truncate" title={row.failureReason}>
                        {row.failureReason || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelected(row)}
                            title="View Message"
                            aria-label={`View message for ${row.customerName}`}
                            className="p-1.5 rounded-md hover:bg-white/10 text-zinc-300"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {row.deliveryStatus === 'failed' && (
                            <button
                              type="button"
                              onClick={() => handleRetry(row)}
                              disabled={busy}
                              title="Retry Failed Message"
                              aria-label="Retry Failed Message"
                              className="p-1.5 rounded-md hover:bg-white/10 text-amber-400 disabled:opacity-50"
                            >
                              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          {(row.deliveryStatus === 'pending' || row.deliveryStatus === 'scheduled') && (
                            <button
                              type="button"
                              onClick={() => handleCancel(row)}
                              disabled={busy}
                              title="Cancel Scheduled Message"
                              aria-label="Cancel Scheduled Message"
                              className="p-1.5 rounded-md hover:bg-rose-500/15 text-rose-400 disabled:opacity-50"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {row.memberId && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSendNow(row)}
                                disabled={busy}
                                title="Send Reminder Now"
                                aria-label="Send Reminder Now"
                                className="p-1.5 rounded-md hover:bg-emerald-500/15 text-emerald-400 disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                              <Link
                                to={`/admin/members/${row.memberId}`}
                                title="View Customer Profile"
                                aria-label="View Customer Profile"
                                className="p-1.5 rounded-md hover:bg-white/10 text-[#A78BFA]"
                              >
                                <User className="w-3.5 h-3.5" />
                              </Link>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Message Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">Message Details</h3>
                <p className="text-xs text-[#A1A1AA]">
                  {selected.customerName} · {selected.recipientE164}
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close">
                <X className="w-5 h-5 text-[#A1A1AA]" />
              </button>
            </div>
            <div className="rounded-xl bg-[#0D0D10] border border-white/[0.08] p-4 text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
              {selected.messagePreview}
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <p className="text-[#A1A1AA]">
                Status:{' '}
                <span className={`font-medium capitalize ${STATUS_CLASS[selected.deliveryStatus]}`}>
                  {selected.deliveryStatus}
                </span>
              </p>
              <p className="text-[#A1A1AA]">
                Meta WAMID: <span className="font-mono text-zinc-300">{selected.wamid || '—'}</span>
              </p>
              {selected.failureReason && (
                <p className="col-span-2 text-rose-300">Failure: {selected.failureReason}</p>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
