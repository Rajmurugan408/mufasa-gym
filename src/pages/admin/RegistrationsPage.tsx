import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Search, CheckCircle2, XCircle, Eye, Loader2, X } from 'lucide-react';
import type {
  MembershipPlan,
  PaymentMethod,
  Registration,
  RegistrationStatus,
} from '../../types/gym.ts';
import type { AdminOutletContext } from '../../components/AdminLayout.tsx';
import { apiRequest, ApiError } from '../../lib/api.ts';
import {
  addCalendarMonths,
  calculatePaymentBreakdown,
  formatDateIST,
  formatINR,
  getTodayIST,
} from '../../lib/gymLogic.ts';
import { PAYMENT_METHOD_OPTIONS } from '../../lib/validation.ts';
import {
  EmptyState,
  InputField,
  inputClass,
  PageSkeleton,
  RegistrationStatusLabel,
  selectClass,
  textareaClass,
} from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function RegistrationsPage() {
  const { realtimeTick, refreshPendingCount } = useOutletContext<AdminOutletContext>();
  const { toast } = useToast();

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [registrationsError, setRegistrationsError] = useState<string | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loadingRegistrations, setLoadingRegistrations] = useState(true);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | RegistrationStatus>('Pending Approval');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [selected, setSelected] = useState<Registration | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectMode, setRejectMode] = useState(false);
  const [processing, setProcessing] = useState(false);

  const [approveForm, setApproveForm] = useState({
    planId: '',
    joiningDate: getTodayIST(),
    startDate: getTodayIST(),
    membershipFee: 0,
    discount: 0,
    initialPayment: 0,
    paymentMethod: 'UPI' as PaymentMethod,
    transactionRef: '',
    assignedTrainer: '',
    adminNotes: '',
  });

  const loadRegistrations = useCallback(async () => {
    setLoadingRegistrations(true);
    setRegistrationsError(null);
    try {
      const regRes = await apiRequest<{ registrations: Registration[] }>('/api/admin/registrations');
      setRegistrations(regRes.registrations);
    } catch (err) {
      setRegistrations([]);
      setRegistrationsError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load registrations');
    } finally {
      setLoadingRegistrations(false);
    }
  }, []);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    try {
      const planRes = await apiRequest<{ plans: MembershipPlan[] }>('/api/admin/plans');
      setPlans(planRes.plans);
    } catch {
      setPlans([]);
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  const load = useCallback(async () => {
    void Promise.all([loadRegistrations(), loadPlans()]);
  }, [loadRegistrations, loadPlans]);

  useEffect(() => {
    void load();
  }, [load, realtimeTick]);

  const filtered = useMemo(() => {
    return registrations.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (dateFilter && r.submittedAt.slice(0, 10) !== dateFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          r.fullName.toLowerCase().includes(q) ||
          r.registrationCode.toLowerCase().includes(q) ||
          r.mobileNumber.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [registrations, statusFilter, dateFilter, search]);

  const openApproval = (reg: Registration) => {
    const plan = plans.find((p) => p.id === reg.preferredPlanId) || plans[0];
    setSelected(reg);
    setRejectMode(false);
    setRejectReason('');
    setApproveForm({
      planId: plan?.id || '',
      joiningDate: reg.preferredJoiningDate || getTodayIST(),
      startDate: reg.preferredJoiningDate || getTodayIST(),
      membershipFee: plan?.price || 0,
      discount: 0,
      initialPayment: plan?.price || 0,
      paymentMethod: 'UPI',
      transactionRef: '',
      assignedTrainer: '',
      adminNotes: '',
    });
    setApproveOpen(true);
  };

  const selectedPlan = plans.find((p) => p.id === approveForm.planId) || null;
  const previewExpiry = selectedPlan
    ? addCalendarMonths(approveForm.startDate, selectedPlan.durationMonths)
    : '';
  const breakdown = calculatePaymentBreakdown(
    approveForm.membershipFee,
    approveForm.discount,
    approveForm.initialPayment,
  );

  const handleApproveSubmit = async () => {
    if (!selected || processing) return;
    setProcessing(true);
    try {
      const res = await apiRequest<{
        member: { memberCode: string; fullName: string };
        payment: { receiptNumber: string } | null;
      }>(`/api/admin/registrations/${selected.id}/approve`, {
        method: 'POST',
        body: JSON.stringify(approveForm),
      });
      toast(
        'success',
        `Approved as ${res.member.memberCode}`,
        res.payment ? `Receipt ${res.payment.receiptNumber} generated.` : 'Membership activated.',
      );
      setApproveOpen(false);
      setSelected(null);
      await load();
      await refreshPendingCount();
    } catch (err) {
      toast('error', 'Approval failed', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessing(false);
    }
  };

  const handleRejectSubmit = async () => {
    if (!selected || processing) return;
    if (!rejectReason.trim()) {
      toast('error', 'Enter a rejection reason');
      return;
    }
    setProcessing(true);
    try {
      await apiRequest(`/api/admin/registrations/${selected.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      toast('info', `Rejected ${selected.registrationCode}`);
      setApproveOpen(false);
      setSelected(null);
      await load();
      await refreshPendingCount();
    } catch (err) {
      toast('error', 'Could not reject registration', err instanceof Error ? err.message : undefined);
    } finally {
      setProcessing(false);
    }
  };

  if (loadingRegistrations || registrationsError || !registrations) {
    return (
      <div className="space-y-4">
        {!registrationsError && <PageSkeleton rows={2} />}
        {registrationsError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{registrationsError}</p>
            <button
              type="button"
              onClick={loadRegistrations}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        {!registrationsError && <PageSkeleton rows={4} />}
      </div>
    );
  }

  const counts = {
    'Pending Approval': registrations.filter((r) => r.status === 'Pending Approval').length,
    Approved: registrations.filter((r) => r.status === 'Approved').length,
    Rejected: registrations.filter((r) => r.status === 'Rejected').length,
  };

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#151518] border border-white/[0.08] w-fit">
          {(['Pending Approval', 'Approved', 'Rejected', 'ALL'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {status === 'ALL' ? 'All' : status}
              {status !== 'ALL' && (
                <span className="ml-1.5 font-mono tabular-nums opacity-80">{counts[status]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, mobile, or REG ID"
              className={`${inputClass} pl-9 w-64 h-10`}
            />
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by submission date"
            className={`${inputClass} w-44 h-10`}
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="text-xs text-[#A78BFA] hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No registrations found"
          description="When customers scan your reception QR code and submit the registration form, they appear here automatically."
        />
      ) : (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#A1A1AA]">
                <th className="py-3 px-4">Reg ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Mobile</th>
                <th className="py-3 px-4">Preferred Plan</th>
                <th className="py-3 px-4">Batch / Goal</th>
                <th className="py-3 px-4">Submitted</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {filtered.map((reg) => (
                <tr key={reg.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="py-3 px-4 font-mono text-xs text-[#A78BFA] tabular-nums whitespace-nowrap">
                    {reg.registrationCode}
                  </td>
                  <td className="py-3 px-4 font-medium text-white">
                    {reg.fullName}
                    <span className="text-xs text-[#A1A1AA] font-normal ml-1.5">
                      {reg.age}y · {reg.gender}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-zinc-300 tabular-nums">
                    {reg.mobileNumber}
                  </td>
                  <td className="py-3 px-4 text-zinc-200">{reg.preferredPlanName}</td>
                  <td className="py-3 px-4 text-xs text-[#A1A1AA]">
                    {reg.batch} · {reg.fitnessGoal}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#A1A1AA] tabular-nums whitespace-nowrap">
                    {formatDateIST(reg.submittedAt)}
                  </td>
                  <td className="py-3 px-4">
                    <RegistrationStatusLabel status={reg.status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openApproval(reg)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6] text-[#C4B5FD] hover:text-white text-xs font-medium transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {reg.status === 'Pending Approval' ? 'Review & Approve' : 'View'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Review / Atomic Approval Modal */}
      {approveOpen && selected && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Review registration ${selected.registrationCode}`}
        >
          <div className="w-full max-w-2xl rounded-2xl bg-[#151518] border border-white/12 p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/[0.08]">
              <div>
                <p className="font-mono text-xs text-[#A78BFA] tabular-nums">
                  {selected.registrationCode}
                </p>
                <h2 className="font-display text-xl font-semibold text-white mt-0.5">
                  {selected.fullName}
                </h2>
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  {selected.age} yrs · {selected.gender} · {selected.mobileNumber}
                  {selected.email ? ` · ${selected.email}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#A1A1AA] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 text-xs border-b border-white/[0.08]">
              <div>
                <span className="text-[#A1A1AA] block">Address</span>
                <span className="text-zinc-200">{selected.address}</span>
              </div>
              <div>
                <span className="text-[#A1A1AA] block">Emergency Contact</span>
                <span className="text-zinc-200 tabular-nums">
                  {selected.emergencyContactName} ({selected.emergencyContactNumber})
                </span>
              </div>
              <div>
                <span className="text-[#A1A1AA] block">Physical & Fitness</span>
                <span className="text-zinc-200 tabular-nums">
                  {selected.heightCm} cm · {selected.weightKg} kg
                  {selected.bmi !== null ? ` · BMI ${selected.bmi}` : ''} · {selected.fitnessGoal}
                </span>
              </div>
              <div>
                <span className="text-[#A1A1AA] block">Medical / Injuries</span>
                <span className="text-zinc-200">
                  {[selected.medicalConditions, selected.previousInjuries].filter(Boolean).join(' / ') || 'None reported'}
                </span>
              </div>
            </div>

            {selected.status === 'Pending Approval' ? (
              rejectMode ? (
                <div className="pt-5 space-y-4">
                  <InputField label="Rejection Reason" required>
                    <textarea
                      rows={3}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Explain why this registration is being rejected"
                      className={textareaClass}
                    />
                  </InputField>
                  <div className="flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setRejectMode(false)}
                      className="h-10 px-4 rounded-lg border border-white/12 text-xs text-zinc-200 hover:bg-white/5"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={handleRejectSubmit}
                      disabled={processing}
                      className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      Confirm Reject
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <InputField label="Membership Plan" required>
                      <select
                        value={approveForm.planId}
                        onChange={(e) => {
                          const plan = plans.find((p) => p.id === e.target.value);
                          setApproveForm((prev) => ({
                            ...prev,
                            planId: e.target.value,
                            membershipFee: plan?.price ?? prev.membershipFee,
                            initialPayment: plan?.price ?? prev.initialPayment,
                          }));
                        }}
                        className={selectClass}
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatINR(p.price)})
                          </option>
                        ))}
                      </select>
                    </InputField>

                    <InputField label="Assigned Trainer" hint="Optional">
                      <input
                        type="text"
                        value={approveForm.assignedTrainer}
                        onChange={(e) =>
                          setApproveForm((prev) => ({ ...prev, assignedTrainer: e.target.value }))
                        }
                        placeholder="Trainer name"
                        className={inputClass}
                      />
                    </InputField>

                    <InputField label="Official Joining Date" required>
                      <input
                        type="date"
                        value={approveForm.joiningDate}
                        onChange={(e) =>
                          setApproveForm((prev) => ({
                            ...prev,
                            joiningDate: e.target.value,
                            startDate: e.target.value,
                          }))
                        }
                        className={inputClass}
                      />
                    </InputField>

                    <InputField
                      label="Membership Start Date"
                      required
                      hint={previewExpiry ? `Expires ${formatDateIST(previewExpiry)}` : undefined}
                    >
                      <input
                        type="date"
                        value={approveForm.startDate}
                        onChange={(e) =>
                          setApproveForm((prev) => ({ ...prev, startDate: e.target.value }))
                        }
                        className={inputClass}
                      />
                    </InputField>

                    <InputField label="Membership Fee (₹)" required>
                      <input
                        type="number"
                        min="0"
                        value={approveForm.membershipFee}
                        onChange={(e) =>
                          setApproveForm((prev) => ({
                            ...prev,
                            membershipFee: Number(e.target.value) || 0,
                          }))
                        }
                        className={`${inputClass} tabular-nums`}
                      />
                    </InputField>

                    <InputField label="Discount (₹)">
                      <input
                        type="number"
                        min="0"
                        value={approveForm.discount}
                        onChange={(e) =>
                          setApproveForm((prev) => ({
                            ...prev,
                            discount: Number(e.target.value) || 0,
                          }))
                        }
                        className={`${inputClass} tabular-nums`}
                      />
                    </InputField>

                    <InputField label="Initial Payment Received (₹)">
                      <input
                        type="number"
                        min="0"
                        value={approveForm.initialPayment}
                        onChange={(e) =>
                          setApproveForm((prev) => ({
                            ...prev,
                            initialPayment: Number(e.target.value) || 0,
                          }))
                        }
                        className={`${inputClass} tabular-nums`}
                      />
                    </InputField>

                    <InputField label="Payment Method">
                      <select
                        value={approveForm.paymentMethod}
                        onChange={(e) =>
                          setApproveForm((prev) => ({
                            ...prev,
                            paymentMethod: e.target.value as PaymentMethod,
                          }))
                        }
                        className={selectClass}
                      >
                        {PAYMENT_METHOD_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </InputField>
                  </div>

                  <div className="rounded-xl bg-[#0D0D10] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-[#A1A1AA]">
                      Final Fee:{' '}
                      <strong className="text-white font-mono tabular-nums">
                        {formatINR(breakdown.finalAmount)}
                      </strong>
                    </span>
                    <span className="text-[#A1A1AA]">
                      Pending Balance:{' '}
                      <strong className="text-amber-400 font-mono tabular-nums">
                        {formatINR(breakdown.balance)}
                      </strong>
                    </span>
                    <span className="text-[#A1A1AA]">
                      Status: <strong className="text-white">{breakdown.paymentStatus}</strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setRejectMode(true)}
                      className="h-10 px-4 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={handleApproveSubmit}
                      disabled={processing}
                      className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-2"
                    >
                      {processing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Approve & Activate Membership
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="pt-4 text-sm text-[#A1A1AA]">
                Status: <RegistrationStatusLabel status={selected.status} />
                {selected.rejectionReason && (
                  <p className="mt-2 text-rose-300 text-xs">Reason: {selected.rejectionReason}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
