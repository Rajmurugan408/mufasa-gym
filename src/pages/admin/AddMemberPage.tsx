import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Save, RotateCcw } from 'lucide-react';
import type {
  FitnessGoal,
  Gender,
  GymBatch,
  MembershipPlan,
  PaymentMethod,
} from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import {
  addCalendarMonths,
  calculateAdultBMI,
  calculateAgeFromDOB,
  calculatePaymentBreakdown,
  formatDateIST,
  formatINR,
  getTodayIST,
} from '../../lib/gymLogic.ts';
import {
  BATCH_OPTIONS,
  FITNESS_GOAL_OPTIONS,
  GENDER_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
} from '../../lib/validation.ts';
import { InputField, inputClass, selectClass, textareaClass } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

function makeDefaultForm(plan?: MembershipPlan) {
  const today = getTodayIST();
  return {
    fullName: '',
    dateOfBirth: '',
    gender: 'Male' as Gender,
    mobileNumber: '',
    whatsappCountryCode: '+91',
    whatsappNumber: '',
    whatsappOptIn: false,
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactNumber: '',
    heightCm: '172',
    weightKg: '70',
    fitnessGoal: 'Muscle Gain' as FitnessGoal,
    previousGymExperience: false,
    experienceDuration: '',
    personalTrainerRequired: false,
    preferredWorkoutTime: '06:30 AM',
    medicalConditions: '',
    previousInjuries: '',
    assignedTrainer: '',
    batch: 'Morning' as GymBatch,
    joiningDate: today,
    startDate: today,
    planId: plan?.id || '',
    membershipFee: plan?.price || 0,
    discount: 0,
    amountPaid: plan?.price || 0,
    paymentMethod: 'Cash' as PaymentMethod,
    transactionRef: '',
    adminNotes: '',
  };
}

export default function AddMemberPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [form, setForm] = useState(() => makeDefaultForm());
  const [sameAsMobile, setSameAsMobile] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ plans: MembershipPlan[] }>('/api/admin/plans')
      .then((res) => {
        const active = res.plans.filter((p) => p.isActive);
        setPlans(active);
        if (active[0]) {
          setForm(makeDefaultForm(active[0]));
        }
      })
      .catch(() => toast('error', 'Failed to load membership plans'));
  }, [toast]);

  const age = useMemo(
    () => (form.dateOfBirth ? calculateAgeFromDOB(form.dateOfBirth) : null),
    [form.dateOfBirth],
  );
  const bmi = useMemo(
    () => calculateAdultBMI(Number(form.heightCm), Number(form.weightKg), age),
    [form.heightCm, form.weightKg, age],
  );
  const selectedPlan = plans.find((p) => p.id === form.planId) || null;
  const expiryDate = selectedPlan
    ? addCalendarMonths(form.startDate, selectedPlan.durationMonths)
    : '';
  const paymentBreakdown = calculatePaymentBreakdown(
    form.membershipFee,
    form.discount,
    form.amountPaid,
  );

  const handleSave = async (addAnother: boolean) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ member: { id: string; memberCode: string } }>(
        '/api/admin/members',
        {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            whatsappNumber: sameAsMobile ? form.mobileNumber : form.whatsappNumber,
            heightCm: Number(form.heightCm),
            weightKg: Number(form.weightKg),
            membershipFee: Number(form.membershipFee),
            discount: Number(form.discount),
            amountPaid: Number(form.amountPaid),
          }),
        },
      );
      toast('success', `Member ${res.member.memberCode} added successfully`);
      if (addAnother) {
        setForm(makeDefaultForm(plans[0]));
      } else {
        navigate(`/admin/members/${res.member.id}`);
      }
    } catch (err) {
      toast('error', 'Could not save member', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        void handleSave(false);
      }}
      className="max-w-5xl space-y-6"
    >
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-white">
          Personal & Contact Details
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <InputField label="Full Name" required>
            <input
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
              className={inputClass}
            />
          </InputField>
          <InputField
            label="Date of Birth"
            required
            hint={age !== null ? `Age: ${age} yrs` : undefined}
          >
            <input
              type="date"
              required
              max={getTodayIST()}
              value={form.dateOfBirth}
              onChange={(e) => setForm((f) => ({ ...f, dateOfBirth: e.target.value }))}
              className={inputClass}
            />
          </InputField>
          <InputField label="Gender" required>
            <select
              value={form.gender}
              onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value as Gender }))}
              className={selectClass}
            >
              {GENDER_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Mobile Number" required>
            <input
              type="tel"
              required
              value={form.mobileNumber}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  mobileNumber: e.target.value,
                  whatsappNumber: sameAsMobile ? e.target.value : f.whatsappNumber,
                }))
              }
              className={`${inputClass} tabular-nums`}
            />
          </InputField>
          {!sameAsMobile && (
            <InputField label="WhatsApp Number" required>
              <input
                type="tel"
                required
                value={form.whatsappNumber}
                onChange={(e) => setForm((f) => ({ ...f, whatsappNumber: e.target.value }))}
                className={`${inputClass} tabular-nums`}
              />
            </InputField>
          )}
          <InputField label="Email Address">
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className={inputClass}
            />
          </InputField>
          <InputField label="Emergency Contact Name" required>
            <input
              type="text"
              required
              value={form.emergencyContactName}
              onChange={(e) => setForm((f) => ({ ...f, emergencyContactName: e.target.value }))}
              className={inputClass}
            />
          </InputField>
          <InputField label="Emergency Contact Number" required>
            <input
              type="tel"
              required
              value={form.emergencyContactNumber}
              onChange={(e) => setForm((f) => ({ ...f, emergencyContactNumber: e.target.value }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={sameAsMobile}
              onChange={(e) => setSameAsMobile(e.target.checked)}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
            WhatsApp same as mobile number
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.whatsappOptIn}
              onChange={(e) => setForm((f) => ({ ...f, whatsappOptIn: e.target.checked }))}
              className="w-4 h-4 accent-emerald-500"
            />
            Customer agreed to WhatsApp confirmation & payment reminders
          </label>
        </div>

        <InputField label="Residential Address" required>
          <textarea
            rows={2}
            required
            value={form.address}
            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            className={textareaClass}
          />
        </InputField>
      </div>

      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-white">Fitness Information</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <InputField label="Height (cm)" required>
            <input
              type="number"
              min="50"
              max="260"
              value={form.heightCm}
              onChange={(e) => setForm((f) => ({ ...f, heightCm: e.target.value }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>
          <InputField label="Weight (kg)" required hint={bmi !== null ? `BMI ${bmi}` : undefined}>
            <input
              type="number"
              min="20"
              max="300"
              value={form.weightKg}
              onChange={(e) => setForm((f) => ({ ...f, weightKg: e.target.value }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>
          <InputField label="Fitness Goal" required>
            <select
              value={form.fitnessGoal}
              onChange={(e) => setForm((f) => ({ ...f, fitnessGoal: e.target.value as FitnessGoal }))}
              className={selectClass}
            >
              {FITNESS_GOAL_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Assigned Trainer">
            <input
              type="text"
              value={form.assignedTrainer}
              onChange={(e) => setForm((f) => ({ ...f, assignedTrainer: e.target.value }))}
              placeholder="Optional"
              className={inputClass}
            />
          </InputField>
        </div>
      </div>

      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-white">
          Membership & Initial Payment
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <InputField label="Membership Plan" required>
            <select
              value={form.planId}
              onChange={(e) => {
                const plan = plans.find((p) => p.id === e.target.value);
                setForm((f) => ({
                  ...f,
                  planId: e.target.value,
                  membershipFee: plan?.price ?? f.membershipFee,
                  amountPaid: plan?.price ?? f.amountPaid,
                }));
              }}
              className={selectClass}
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatINR(p.price)}
                </option>
              ))}
            </select>
          </InputField>

          <InputField label="Official Joining Date" required>
            <input
              type="date"
              required
              value={form.joiningDate}
              onChange={(e) =>
                setForm((f) => ({ ...f, joiningDate: e.target.value, startDate: e.target.value }))
              }
              className={inputClass}
            />
          </InputField>

          <InputField
            label="Start Date"
            required
            hint={expiryDate ? `Expires ${formatDateIST(expiryDate)}` : undefined}
          >
            <input
              type="date"
              required
              value={form.startDate}
              onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
              className={inputClass}
            />
          </InputField>

          <InputField label="Batch" required>
            <select
              value={form.batch}
              onChange={(e) => setForm((f) => ({ ...f, batch: e.target.value as GymBatch }))}
              className={selectClass}
            >
              {BATCH_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </InputField>

          <InputField label="Membership Fees (₹)" required>
            <input
              type="number"
              min="0"
              value={form.membershipFee}
              onChange={(e) =>
                setForm((f) => ({ ...f, membershipFee: Number(e.target.value) || 0 }))
              }
              className={`${inputClass} tabular-nums`}
            />
          </InputField>

          <InputField label="Discount (₹)">
            <input
              type="number"
              min="0"
              value={form.discount}
              onChange={(e) => setForm((f) => ({ ...f, discount: Number(e.target.value) || 0 }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>

          <InputField label="Amount Paid (₹)">
            <input
              type="number"
              min="0"
              value={form.amountPaid}
              onChange={(e) => setForm((f) => ({ ...f, amountPaid: Number(e.target.value) || 0 }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>

          <InputField label="Payment Method">
            <select
              value={form.paymentMethod}
              onChange={(e) =>
                setForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))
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

          <InputField label="Transaction Ref" hint="Optional">
            <input
              type="text"
              value={form.transactionRef}
              onChange={(e) => setForm((f) => ({ ...f, transactionRef: e.target.value }))}
              placeholder="UPI ref / receipt no."
              className={inputClass}
            />
          </InputField>
        </div>

        <div className="rounded-xl bg-[#0D0D10] border border-white/[0.08] p-4 flex flex-wrap gap-6 text-xs">
          <span className="text-[#A1A1AA]">
            Final Amount:{' '}
            <strong className="text-white font-mono tabular-nums">
              {formatINR(paymentBreakdown.finalAmount)}
            </strong>
          </span>
          <span className="text-[#A1A1AA]">
            Balance:{' '}
            <strong className="text-amber-400 font-mono tabular-nums">
              {formatINR(paymentBreakdown.balance)}
            </strong>
          </span>
          <span className="text-[#A1A1AA]">
            Payment Status: <strong className="text-white">{paymentBreakdown.paymentStatus}</strong>
          </span>
        </div>

        <InputField label="Internal Admin Notes" hint="Optional">
          <textarea
            rows={2}
            value={form.adminNotes}
            onChange={(e) => setForm((f) => ({ ...f, adminNotes: e.target.value }))}
            className={textareaClass}
          />
        </InputField>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setForm(makeDefaultForm(plans[0]))}
            className="h-11 px-4 rounded-lg border border-white/12 text-sm text-zinc-300 hover:bg-white/5 inline-flex items-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => navigate('/admin/members')}
            className="h-11 px-4 rounded-lg text-sm text-[#A1A1AA] hover:text-white"
          >
            Cancel
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSave(true)}
            disabled={submitting}
            className="h-11 px-4 rounded-lg bg-[#151518] hover:bg-[#1C1C21] border border-white/12 text-sm font-medium text-white"
          >
            Save & Add Another
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-11 px-6 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Member
          </button>
        </div>
      </div>
    </form>
  );
}
