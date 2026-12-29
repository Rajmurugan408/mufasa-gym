import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarCheck,
  CreditCard,
  Download,
  Edit3,
  MessageCircle,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  GymSettings,
  MemberDetailPayload,
  MembershipPlan,
  PaymentMethod,
} from '../../types/gym.ts';
import { apiRequest, ApiError } from '../../lib/api.ts';
import {
  buildWhatsAppReminderUrl,
  formatDateIST,
  formatINR,
  formatTimeIST,
  getTodayIST,
} from '../../lib/gymLogic.ts';
import { PAYMENT_METHOD_OPTIONS } from '../../lib/validation.ts';
import {
  generateMembershipCardPDF,
  generatePaymentReceiptPDF,
} from '../../lib/exports.ts';
import {
  InputField,
  inputClass,
  MembershipStatusLabel,
  PageSkeleton,
  PaymentStatusLabel,
  selectClass,
  textareaClass,
} from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function MemberDetailPage() {
  const { id } = useParams();
  const { toast } = useToast();

  const [detail, setDetail] = useState<MemberDetailPayload | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [settings, setSettings] = useState<GymSettings | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [loadingSettings, setLoadingSettings] = useState(true);

  const [renewOpen, setRenewOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const [weightInput, setWeightInput] = useState('');
  const [weightNote, setWeightNote] = useState('');

  const [renewForm, setRenewForm] = useState({
    planId: '',
    chosenStartDate: getTodayIST(),
    membershipFee: 0,
    discount: 0,
    initialPayment: 0,
    paymentMethod: 'UPI' as PaymentMethod,
    transactionRef: '',
  });

  const [payForm, setPayForm] = useState({
    amount: 0,
    paymentMethod: 'UPI' as PaymentMethod,
    transactionRef: '',
    paymentDate: getTodayIST(),
    notes: '',
  });

  const [editForm, setEditForm] = useState({
    fullName: '',
    mobileNumber: '',
    email: '',
    address: '',
    assignedTrainer: '',
    adminNotes: '',
  });

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const dRes = await apiRequest<MemberDetailPayload>(`/api/admin/members/${id}`);
      setDetail(dRes);
      setEditForm({
        fullName: dRes.member.fullName,
        mobileNumber: dRes.member.mobileNumber,
        email: dRes.member.email,
        address: dRes.member.address,
        assignedTrainer: dRes.member.assignedTrainer,
        adminNotes: dRes.member.adminNotes,
      });
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Member not found');
    } finally {
      setLoadingDetail(false);
    }
  }, [id]);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    try {
      const pRes = await apiRequest<{ plans: MembershipPlan[] }>('/api/admin/plans');
      setPlans(pRes.plans);
    } catch {
      setPlans([]);
    } finally {
      setLoadingPlans(false);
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
    void Promise.all([loadDetail(), loadPlans(), loadSettings()]);
  }, [loadDetail, loadPlans, loadSettings]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadingDetail || detailError || !detail) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={2} />
        {detailError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{detailError}</p>
            <button
              type="button"
              onClick={loadDetail}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        <PageSkeleton rows={4} />
      </div>
    );
  }

  if (loadingSettings || !settings) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={4} />
      </div>
    );
  }

  const { member, memberships, payments, attendance, progress } = detail;

  const handleCheckIn = async () => {
    try {
      await apiRequest('/api/admin/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ memberId: member.id }),
      });
      toast('success', `${member.fullName} checked in`);
      await load();
    } catch (err) {
      toast('error', 'Check-in failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRenewSubmit = async () => {
    try {
      await apiRequest(`/api/admin/members/${member.id}/renew`, {
        method: 'POST',
        body: JSON.stringify(renewForm),
      });
      toast('success', 'Membership renewed successfully');
      setRenewOpen(false);
      await load();
    } catch (err) {
      toast('error', 'Renewal failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handlePaySubmit = async () => {
    if (!member.currentMembership) return;
    try {
      await apiRequest('/api/admin/payments', {
        method: 'POST',
        body: JSON.stringify({
          memberId: member.id,
          membershipId: member.currentMembership.id,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          transactionRef: payForm.transactionRef,
          paymentDate: payForm.paymentDate,
          notes: payForm.notes,
          idempotencyKey: `pay-${member.id}-${Date.now()}`,
        }),
      });
      toast('success', 'Payment recorded and receipt generated');
      setPayOpen(false);
      await load();
    } catch (err) {
      toast('error', 'Payment failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleEditSubmit = async () => {
    try {
      await apiRequest(`/api/admin/members/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      toast('success', 'Profile updated');
      setEditOpen(false);
      await load();
    } catch {
      toast('error', 'Failed to update profile');
    }
  };

  const handleLogWeight = async () => {
    if (!weightInput) return;
    try {
      await apiRequest(`/api/admin/members/${member.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({ weightKg: Number(weightInput), notes: weightNote }),
      });
      toast('success', 'Weight progress recorded');
      setWeightInput('');
      setWeightNote('');
      await load();
    } catch (err) {
      toast('error', 'Could not save weight', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleWhatsAppConsent = async (enable: boolean) => {
    try {
      await apiRequest(`/api/admin/members/${member.id}/whatsapp-consent`, {
        method: 'POST',
        body: JSON.stringify({
          countryCode: member.whatsappCountryCode || '+91',
          whatsappNumber: member.whatsappNumberE164 || member.whatsappNumber,
          consentStatus: enable,
          optedOut: !enable,
        }),
      });
      toast('success', enable ? 'WhatsApp messages enabled' : 'WhatsApp messages disabled');
      await load();
    } catch (err) {
      toast('error', 'Could not update consent', err instanceof Error ? err.message : undefined);
    }
  };

  const waUrl = buildWhatsAppReminderUrl(member.whatsappNumber, settings.reminderTemplate, {
    memberName: member.fullName,
    expiryDate: formatDateIST(member.expiryDate),
    gymName: settings.gymName,
  });

  return (
    <div className="space-y-6">
      <Link
        to="/admin/members"
        className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to All Members
      </Link>

      {/* Profile Header Card */}
      <div className="rounded-2xl bg-[#151518] border border-white/[0.08] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="w-20 h-20 rounded-xl bg-[#0D0D10] border border-white/12 overflow-hidden flex items-center justify-center shrink-0">
            {member.profilePhotoUrl ? (
              <img src={member.profilePhotoUrl} alt={member.fullName} className="w-full h-full object-cover" />
            ) : (
              <User className="w-8 h-8 text-zinc-500" />
            )}
          </div>
          <div>
            <p className="font-mono text-xs text-[#A78BFA] tabular-nums">{member.memberCode}</p>
            <h2 className="font-display text-2xl font-bold text-white">{member.fullName}</h2>
            <p className="text-xs text-[#A1A1AA] mt-1">
              {member.age} yrs · {member.gender} · {member.mobileNumber} · {member.batch} Batch
            </p>
            <div className="flex items-center gap-4 mt-2">
              <MembershipStatusLabel status={member.membershipStatus} />
              <span className="text-[#A1A1AA] text-xs">·</span>
              <PaymentStatusLabel status={member.paymentStatus} />
              <span className="text-[#A1A1AA] text-xs">·</span>
              <span className="text-xs text-zinc-300 tabular-nums">
                {member.remainingDays !== null
                  ? member.remainingDays < 0
                    ? `Expired ${Math.abs(member.remainingDays)}d ago`
                    : `${member.remainingDays} days remaining`
                  : 'No active plan'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="h-9 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs text-white inline-flex items-center gap-1.5"
          >
            <Edit3 className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => {
              const p = plans[0];
              setRenewForm({
                planId: p?.id || '',
                chosenStartDate: getTodayIST(),
                membershipFee: p?.price || 0,
                discount: 0,
                initialPayment: p?.price || 0,
                paymentMethod: 'UPI',
                transactionRef: '',
              });
              setRenewOpen(true);
            }}
            className="h-9 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Renew
          </button>
          {member.pendingBalance > 0 && (
            <button
              type="button"
              onClick={() => {
                setPayForm({
                  amount: member.pendingBalance,
                  paymentMethod: 'UPI',
                  transactionRef: '',
                  paymentDate: getTodayIST(),
                  notes: `Balance payment (${member.planName})`,
                });
                setPayOpen(true);
              }}
              className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Collect {formatINR(member.pendingBalance)}
            </button>
          )}
          <button
            type="button"
            onClick={handleCheckIn}
            className="h-9 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs text-white inline-flex items-center gap-1.5"
          >
            <CalendarCheck className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Check In
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs text-white inline-flex items-center gap-1.5"
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
            WhatsApp
          </a>
          <button
            type="button"
            onClick={() => generateMembershipCardPDF(member, settings)}
            className="h-9 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs text-white inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-[#8B5CF6]" />
            ID Card PDF
          </button>
        </div>
      </div>

      {/* Info Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-2.5 text-xs">
          <h3 className="font-display text-sm font-semibold text-white mb-3">Contact & Emergency</h3>
          <p className="text-[#A1A1AA]">Mobile: <span className="text-white font-mono">{member.mobileNumber}</span></p>
          <p className="text-[#A1A1AA]">
            WhatsApp:{' '}
            <span className="text-white font-mono">
              {member.whatsappNumberE164 || member.whatsappNumber}
            </span>
          </p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[#A1A1AA]">
              WA Updates:{' '}
              <span
                className={
                  member.whatsappOptedOut
                    ? 'text-rose-400 font-medium'
                    : member.whatsappOptIn
                      ? 'text-emerald-400 font-medium'
                      : 'text-zinc-400'
                }
              >
                {member.whatsappOptedOut
                  ? 'Opted Out'
                  : member.whatsappOptIn
                    ? 'Opted In'
                    : 'Not Opted In'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => handleToggleWhatsAppConsent(!(member.whatsappOptIn && !member.whatsappOptedOut))}
              className="text-xs text-[#A78BFA] hover:text-white underline underline-offset-2"
            >
              {member.whatsappOptIn && !member.whatsappOptedOut ? 'Opt out' : 'Opt in'}
            </button>
          </div>
          <p className="text-[#A1A1AA]">Email: <span className="text-white">{member.email || '—'}</span></p>
          <p className="text-[#A1A1AA]">Address: <span className="text-zinc-200">{member.address}</span></p>
          <p className="text-[#A1A1AA] pt-2 border-t border-white/[0.06]">
            Emergency: <span className="text-white">{member.emergencyContactName} ({member.emergencyContactNumber})</span>
          </p>
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-2.5 text-xs">
          <h3 className="font-display text-sm font-semibold text-white mb-3">Fitness Profile</h3>
          <p className="text-[#A1A1AA]">Goal: <span className="text-white">{member.fitnessGoal}</span></p>
          <p className="text-[#A1A1AA]">Height / Weight: <span className="text-white tabular-nums">{member.heightCm} cm / {member.weightKg} kg</span></p>
          <p className="text-[#A1A1AA]">BMI: <span className="text-white font-mono">{member.bmi ?? 'N/A'}</span></p>
          <p className="text-[#A1A1AA]">Assigned Trainer: <span className="text-white">{member.assignedTrainer || 'None'}</span></p>
          <p className="text-[#A1A1AA]">Medical: <span className="text-zinc-200">{member.medicalConditions || 'None reported'}</span></p>
          <p className="text-[#A1A1AA]">Injuries: <span className="text-zinc-200">{member.previousInjuries || 'None reported'}</span></p>
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-2.5 text-xs">
          <h3 className="font-display text-sm font-semibold text-white mb-3">Current Membership</h3>
          <p className="text-[#A1A1AA]">Plan: <span className="text-white font-medium">{member.planName}</span></p>
          <p className="text-[#A1A1AA]">Start: <span className="text-white tabular-nums">{formatDateIST(member.startDate)}</span></p>
          <p className="text-[#A1A1AA]">Expiry: <span className="text-white tabular-nums">{formatDateIST(member.expiryDate)}</span></p>
          <p className="text-[#A1A1AA]">Total Fees: <span className="text-white font-mono">{formatINR(member.totalFees)}</span></p>
          <p className="text-[#A1A1AA]">Amount Paid: <span className="text-emerald-400 font-mono">{formatINR(member.amountPaid)}</span></p>
          <p className="text-[#A1A1AA]">Balance: <span className="text-rose-400 font-mono">{formatINR(member.pendingBalance)}</span></p>
        </div>
      </div>

      {/* Weight Progress Chart + Log */}
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <h3 className="font-display text-sm font-semibold text-white">Weight Progress History</h3>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="0.1"
              placeholder="Weight (kg)"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              className={`${inputClass} h-9 w-28`}
            />
            <input
              type="text"
              placeholder="Notes"
              value={weightNote}
              onChange={(e) => setWeightNote(e.target.value)}
              className={`${inputClass} h-9 w-40`}
            />
            <button
              type="button"
              onClick={handleLogWeight}
              className="h-9 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white whitespace-nowrap"
            >
              Log Weight
            </button>
          </div>
        </div>
        {progress.length < 2 ? (
          <p className="text-xs text-[#A1A1AA] py-4">
            {progress.length === 1
              ? `Initial reading: ${progress[0].weightKg} kg on ${formatDateIST(progress[0].recordedDate)}. Log another entry to view trend.`
              : 'No weight entries recorded yet.'}
          </p>
        ) : (
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={progress}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="recordedDate" stroke="#A1A1AA" fontSize={11} />
                <YAxis stroke="#A1A1AA" fontSize={11} domain={['auto', 'auto']} />
                <Tooltip contentStyle={{ backgroundColor: '#0D0D10', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8 }} />
                <Line type="monotone" dataKey="weightKg" stroke="#8B5CF6" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* History Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-3">Payment History</h3>
          {payments.length === 0 ? (
            <p className="text-xs text-[#A1A1AA] py-4">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.06] text-xs">
              {payments.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-white font-mono">{p.receiptNumber} · {formatINR(p.amount)}</p>
                    <p className="text-[#A1A1AA]">{p.paymentMethod} · {formatDateIST(p.paymentDate)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => generatePaymentReceiptPDF(p, settings)}
                    className="text-[#A78BFA] hover:text-white inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    Receipt
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-3">Attendance & Membership History</h3>
          <div className="space-y-4 text-xs">
            <div>
              <p className="text-[#A1A1AA] mb-1.5 font-medium">Memberships</p>
              {memberships.map((ms) => (
                <div key={ms.id} className="py-1.5 flex justify-between border-b border-white/[0.05]">
                  <span className="text-zinc-200">{ms.planName} ({formatDateIST(ms.startDate)} – {formatDateIST(ms.expiryDate)})</span>
                  <span className="font-mono text-[#A78BFA]">{ms.status}</span>
                </div>
              ))}
            </div>
            <div>
              <p className="text-[#A1A1AA] mb-1.5 font-medium">Recent Attendance</p>
              {attendance.length === 0 ? (
                <p className="text-[#A1A1AA]">No check-ins yet.</p>
              ) : (
                attendance.slice(0, 6).map((a) => (
                  <div key={a.id} className="py-1.5 flex justify-between border-b border-white/[0.05]">
                    <span className="text-zinc-300 tabular-nums">{formatDateIST(a.date)}</span>
                    <span className="font-mono text-[#A1A1AA]">
                      {formatTimeIST(a.checkInTime)} – {a.checkOutTime ? formatTimeIST(a.checkOutTime) : 'Inside'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Renew Modal */}
      {renewOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-display text-lg font-semibold text-white">Renew Membership</h2>
              <button type="button" onClick={() => setRenewOpen(false)} aria-label="Close"><X className="w-5 h-5 text-[#A1A1AA]" /></button>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Active memberships extend automatically from the current expiry date. Expired memberships start on the chosen date below.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InputField label="Plan">
                <select
                  value={renewForm.planId}
                  onChange={(e) => {
                    const p = plans.find((x) => x.id === e.target.value);
                    setRenewForm((f) => ({ ...f, planId: e.target.value, membershipFee: p?.price ?? 0, initialPayment: p?.price ?? 0 }));
                  }}
                  className={selectClass}
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({formatINR(p.price)})</option>
                  ))}
                </select>
              </InputField>
              <InputField label="Start Date (if expired)">
                <input type="date" value={renewForm.chosenStartDate} onChange={(e) => setRenewForm((f) => ({ ...f, chosenStartDate: e.target.value }))} className={inputClass} />
              </InputField>
              <InputField label="Fee (₹)">
                <input type="number" min="0" value={renewForm.membershipFee} onChange={(e) => setRenewForm((f) => ({ ...f, membershipFee: Number(e.target.value) || 0 }))} className={inputClass} />
              </InputField>
              <InputField label="Discount (₹)">
                <input type="number" min="0" value={renewForm.discount} onChange={(e) => setRenewForm((f) => ({ ...f, discount: Number(e.target.value) || 0 }))} className={inputClass} />
              </InputField>
              <InputField label="Initial Payment (₹)">
                <input type="number" min="0" value={renewForm.initialPayment} onChange={(e) => setRenewForm((f) => ({ ...f, initialPayment: Number(e.target.value) || 0 }))} className={inputClass} />
              </InputField>
              <InputField label="Method">
                <select value={renewForm.paymentMethod} onChange={(e) => setRenewForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))} className={selectClass}>
                  {PAYMENT_METHOD_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </InputField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRenewOpen(false)} className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200">Cancel</button>
              <button type="button" onClick={handleRenewSubmit} className="h-9 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white">Confirm Renewal</button>
            </div>
          </div>
        </div>
      )}

      {/* Collect Payment Modal */}
      {payOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-display text-lg font-semibold text-white">Collect Payment</h2>
              <button type="button" onClick={() => setPayOpen(false)} aria-label="Close"><X className="w-5 h-5 text-[#A1A1AA]" /></button>
            </div>
            <InputField label="Amount (₹)">
              <input type="number" min="1" max={member.pendingBalance} value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: Number(e.target.value) || 0 }))} className={inputClass} />
            </InputField>
            <InputField label="Method">
              <select value={payForm.paymentMethod} onChange={(e) => setPayForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))} className={selectClass}>
                {PAYMENT_METHOD_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </InputField>
            <InputField label="Transaction Reference">
              <input type="text" value={payForm.transactionRef} onChange={(e) => setPayForm((f) => ({ ...f, transactionRef: e.target.value }))} className={inputClass} />
            </InputField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayOpen(false)} className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200">Cancel</button>
              <button type="button" onClick={handlePaySubmit} className="h-9 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white">Record Payment</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-display text-lg font-semibold text-white">Edit Member Profile</h2>
              <button type="button" onClick={() => setEditOpen(false)} aria-label="Close"><X className="w-5 h-5 text-[#A1A1AA]" /></button>
            </div>
            <InputField label="Full Name">
              <input type="text" value={editForm.fullName} onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))} className={inputClass} />
            </InputField>
            <InputField label="Mobile Number">
              <input type="text" value={editForm.mobileNumber} onChange={(e) => setEditForm((f) => ({ ...f, mobileNumber: e.target.value }))} className={inputClass} />
            </InputField>
            <InputField label="Assigned Trainer">
              <input type="text" value={editForm.assignedTrainer} onChange={(e) => setEditForm((f) => ({ ...f, assignedTrainer: e.target.value }))} className={inputClass} />
            </InputField>
            <InputField label="Admin Notes">
              <textarea rows={2} value={editForm.adminNotes} onChange={(e) => setEditForm((f) => ({ ...f, adminNotes: e.target.value }))} className={textareaClass} />
            </InputField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditOpen(false)} className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200">Cancel</button>
              <button type="button" onClick={handleEditSubmit} className="h-9 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white">Save Changes</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
