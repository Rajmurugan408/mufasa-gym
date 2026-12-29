import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Printer, X } from 'lucide-react';
import type {
  GymSettings,
  MemberDirectoryRow,
  Payment,
  PaymentMethod,
} from '../../types/gym.ts';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatDateIST, formatINR, getTodayIST } from '../../lib/gymLogic.ts';
import { PAYMENT_METHOD_OPTIONS } from '../../lib/validation.ts';
import { generatePaymentReceiptPDF } from '../../lib/exports.ts';
import {
  EmptyState,
  InputField,
  inputClass,
  PageSkeleton,
  selectClass,
} from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function PaymentsPage() {
  const { toast } = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [members, setMembers] = useState<MemberDirectoryRow[]>([]);
  const [settings, setSettings] = useState<GymSettings | null>(null);
  const [summary, setSummary] = useState({
    dailyCollection: 0,
    monthlyCollection: 0,
    yearlyCollection: 0,
  });
  const [loadingPayments, setLoadingPayments] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [idemKey, setIdemKey] = useState('');

  const [form, setForm] = useState({
    memberId: '',
    amount: 0,
    paymentMethod: 'UPI' as PaymentMethod,
    transactionRef: '',
    paymentDate: getTodayIST(),
    notes: '',
  });

  const loadPaymentsData = useCallback(async () => {
    setLoadingPayments(true);
    setPaymentsError(null);
    try {
      const pRes = await apiRequest<{
        payments: Payment[];
        summary: { dailyCollection: number; monthlyCollection: number; yearlyCollection: number };
      }>('/api/admin/payments');
      setPayments(pRes.payments);
      setSummary(pRes.summary);
    } catch (err) {
      setPayments([]);
      setSummary({ dailyCollection: 0, monthlyCollection: 0, yearlyCollection: 0 });
      setPaymentsError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load payments');
    } finally {
      setLoadingPayments(false);
    }
  }, []);

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    try {
      const mRes = await apiRequest<{ members: MemberDirectoryRow[] }>('/api/admin/members');
      setMembers(mRes.members.filter((m) => !m.isArchived && m.pendingBalance > 0));
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const sRes = await apiRequest<{ settings: GymSettings }>('/api/admin/settings');
      setSettings(sRes.settings);
    } catch {
      setSettings(null);
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  const load = useCallback(async () => {
    void Promise.all([loadPaymentsData(), loadMembers(), loadSettings()]);
  }, [loadPaymentsData, loadMembers, loadSettings]);

  useEffect(() => {
    void load();
  }, [load]);

  const openModal = () => {
    const first = members[0];
    setIdemKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setForm({
      memberId: first?.id || '',
      amount: first?.pendingBalance || 0,
      paymentMethod: 'UPI',
      transactionRef: '',
      paymentDate: getTodayIST(),
      notes: first ? `Balance payment (${first.planName})` : '',
    });
    setModalOpen(true);
  };

  const selectedMember = members.find((m) => m.id === form.memberId) || null;

  const handleRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember?.currentMembership || submitting) return;
    setSubmitting(true);
    try {
      await apiRequest('/api/admin/payments', {
        method: 'POST',
        body: JSON.stringify({
          memberId: selectedMember.id,
          membershipId: selectedMember.currentMembership.id,
          amount: Number(form.amount),
          paymentMethod: form.paymentMethod,
          transactionRef: form.transactionRef,
          paymentDate: form.paymentDate,
          notes: form.notes,
          idempotencyKey: idemKey,
        }),
      });
      toast('success', 'Payment recorded successfully');
      setModalOpen(false);
      await load();
    } catch (err) {
      toast('error', 'Could not record payment', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const paymentsReady = loadingPayments === false && paymentsError === null; const settingsReady = loadingSettings === false && settings !== null;

  if (!paymentsReady || !settingsReady) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {loadingPayments && <PageSkeleton rows={1} />}
          {paymentsError && (
            <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
              <p className="text-xs text-rose-400">{paymentsError}</p>
              <button
                type="button"
                onClick={loadPaymentsData}
                className="mt-2 h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                Retry
              </button>
            </div>
          )}
          {!loadingPayments && !paymentsError && <PageSkeleton rows={1} />}
        </div>
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          {loadingSettings ? <PageSkeleton rows={1} /> : <PageSkeleton rows={4} />}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <p className="text-xs text-[#A1A1AA]">Today&apos;s Collection</p>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-400 tabular-nums">
            {formatINR(summary.dailyCollection)}
          </p>
        </div>
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <p className="text-xs text-[#A1A1AA]">Monthly Collection</p>
          <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
            {formatINR(summary.monthlyCollection)}
          </p>
        </div>
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <p className="text-xs text-[#A1A1AA]">Yearly Collection</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#A78BFA] tabular-nums">
            {formatINR(summary.yearlyCollection)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#A1A1AA]">
          Only actual collected payments are counted as revenue. All receipts are assigned unique numbers.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print h-10 px-3.5 rounded-lg bg-[#151518] border border-white/12 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Print
          </button>
          <button
            type="button"
            onClick={openModal}
            disabled={members.length === 0}
            className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        </div>
      </div>

      {payments.length === 0 ? (
        <EmptyState
          title="No payments recorded yet"
          description="Collected membership fees and balance payments will appear here with downloadable PDF receipts."
        />
      ) : (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[760px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-[#A1A1AA] font-medium">
                <th className="py-3 px-4">Receipt #</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {payments.map((p) => (
                <tr key={p.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4 font-mono text-[#A78BFA] tabular-nums">{p.receiptNumber}</td>
                  <td className="py-3 px-4 text-zinc-300 tabular-nums">{formatDateIST(p.paymentDate)}</td>
                  <td className="py-3 px-4 text-white font-medium">
                    {p.memberName}
                    <span className="text-[#A1A1AA] font-mono font-normal ml-1.5">{p.memberCode}</span>
                  </td>
                  <td className="py-3 px-4 text-zinc-300">{p.paymentMethod}</td>
                  <td className="py-3 px-4 font-mono text-[#A1A1AA]">{p.transactionRef || '—'}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                    {formatINR(p.amount)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => generatePaymentReceiptPDF(p, settings)}
                      className="inline-flex items-center gap-1 text-[#A78BFA] hover:text-white font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleRecord} className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-display text-lg font-semibold text-white">Record Pending Payment</h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X className="w-5 h-5 text-[#A1A1AA]" /></button>
            </div>
            <InputField label="Member with Pending Balance" required>
              <select
                value={form.memberId}
                onChange={(e) => {
                  const m = members.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    memberId: e.target.value,
                    amount: m?.pendingBalance || 0,
                    notes: m ? `Balance payment (${m.planName})` : '',
                  }));
                }}
                className={selectClass}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.memberCode}) — Due {formatINR(m.pendingBalance)}
                  </option>
                ))}
              </select>
            </InputField>
            <div className="grid grid-cols-2 gap-3">
              <InputField label="Amount (₹)" required>
                <input
                  type="number"
                  min="1"
                  max={selectedMember?.pendingBalance || undefined}
                  required
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: Number(e.target.value) || 0 }))}
                  className={inputClass}
                />
              </InputField>
              <InputField label="Date" required>
                <input
                  type="date"
                  required
                  value={form.paymentDate}
                  onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
                  className={inputClass}
                />
              </InputField>
            </div>
            <InputField label="Payment Method">
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))}
                className={selectClass}
              >
                {PAYMENT_METHOD_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </InputField>
            <InputField label="Transaction Ref" hint="Optional">
              <input
                type="text"
                value={form.transactionRef}
                onChange={(e) => setForm((f) => ({ ...f, transactionRef: e.target.value }))}
                className={inputClass}
              />
            </InputField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200">Cancel</button>
              <button type="submit" disabled={submitting} className="h-9 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white disabled:opacity-60">
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
