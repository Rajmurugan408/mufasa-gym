import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Edit3, X } from 'lucide-react';
import type { MembershipPlan } from '../../types/gym.ts';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatINR } from '../../lib/gymLogic.ts';
import { InputField, inputClass, PageSkeleton, textareaClass } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function PlansPage() {
  const { toast } = useToast();
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MembershipPlan | null>(null);
  const [form, setForm] = useState({
    name: '',
    durationMonths: 1,
    price: 1500,
    description: '',
    personalTrainingIncluded: false,
    isActive: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setPlansError(null);
    try {
      const res = await apiRequest<{ plans: MembershipPlan[] }>('/api/admin/plans');
      setPlans(res.plans);
    } catch (err) {
      setPlans([]);
      setPlansError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || plansError || !plans) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={2} />
        {plansError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{plansError}</p>
            <button
              type="button"
              onClick={load}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        <PageSkeleton rows={2} />
      </div>
    );
  }

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      durationMonths: 1,
      price: 1500,
      description: '',
      personalTrainingIncluded: false,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (plan: MembershipPlan) => {
    setEditing(plan);
    setForm({
      name: plan.name,
      durationMonths: plan.durationMonths,
      price: plan.price,
      description: plan.description,
      personalTrainingIncluded: plan.personalTrainingIncluded,
      isActive: plan.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/admin/plans/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        toast('success', 'Membership plan updated');
      } else {
        await apiRequest('/api/admin/plans', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast('success', 'Membership plan created');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast('error', 'Could not save plan', err instanceof Error ? err.message : undefined);
    }
  };

  const toggleActive = async (plan: MembershipPlan) => {
    try {
      await apiRequest(`/api/admin/plans/${plan.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !plan.isActive }),
      });
      toast('success', `${plan.name} ${plan.isActive ? 'deactivated' : 'activated'}`);
      await load();
    } catch {
      toast('error', 'Could not update plan status');
    }
  };

  if (loading) return <PageSkeleton rows={4} />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-[#A1A1AA]">
          Active plans automatically appear on the public customer welcome and registration pages.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New Plan
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={`rounded-xl bg-[#151518] border p-5 flex flex-col ${
              plan.isActive ? 'border-white/[0.08]' : 'border-white/[0.04] opacity-70'
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-[#A78BFA] tabular-nums">
                {plan.durationMonths} {plan.durationMonths === 1 ? 'Month' : 'Months'}
              </span>
              <span className={`text-xs font-medium ${plan.isActive ? 'text-emerald-400' : 'text-[#A1A1AA]'}`}>
                {plan.isActive ? 'Active' : 'Inactive'}
              </span>
            </div>
            <h2 className="font-display text-lg font-semibold text-white mt-1">{plan.name}</h2>
            <p className="font-display text-2xl font-bold text-white mt-3 tabular-nums">
              {formatINR(plan.price)}
            </p>
            <p className="text-xs text-[#A1A1AA] mt-2 flex-1 leading-relaxed">
              {plan.description || 'Standard gym floor access.'}
            </p>
            {plan.personalTrainingIncluded && (
              <p className="text-xs text-emerald-400 mt-2">Personal training included</p>
            )}
            <div className="mt-5 pt-4 border-t border-white/[0.06] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openEdit(plan)}
                className="text-xs text-zinc-200 hover:text-white inline-flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#8B5CF6]" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => toggleActive(plan)}
                className="text-xs text-[#A1A1AA] hover:text-white"
              >
                {plan.isActive ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-white">
                {editing ? 'Edit Plan' : 'Create Membership Plan'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X className="w-5 h-5 text-[#A1A1AA]" /></button>
            </div>
            <InputField label="Plan Name" required>
              <input type="text" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Student Quarterly" className={inputClass} />
            </InputField>
            <div className="grid grid-cols-2 gap-3">
              <InputField label="Duration (Months)" required>
                <input type="number" min="1" max="60" required value={form.durationMonths} onChange={(e) => setForm((f) => ({ ...f, durationMonths: Number(e.target.value) || 1 }))} className={inputClass} />
              </InputField>
              <InputField label="Price (₹)" required>
                <input type="number" min="0" required value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: Number(e.target.value) || 0 }))} className={inputClass} />
              </InputField>
            </div>
            <InputField label="Description">
              <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={textareaClass} />
            </InputField>
            <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input type="checkbox" checked={form.personalTrainingIncluded} onChange={(e) => setForm((f) => ({ ...f, personalTrainingIncluded: e.target.checked }))} className="accent-[#8B5CF6]" />
              Includes Personal Training
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200">Cancel</button>
              <button type="submit" className="h-9 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white">Save Plan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
