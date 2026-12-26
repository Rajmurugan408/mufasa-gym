import { useState } from 'react';
import { Loader2, PauseCircle, PlayCircle, Save } from 'lucide-react';
import type { WhatsAppReminderOffset, WhatsAppSettings } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { REMINDER_OFFSET_OPTIONS } from '../../lib/whatsappLogic.ts';
import { InputField, inputClass } from '../BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

interface Props {
  settings: WhatsAppSettings;
  onUpdated: () => Promise<void>;
}

export function WhatsAppSettingsTab({ settings, onUpdated }: Props) {
  const { toast } = useToast();
  const [form, setForm] = useState<WhatsAppSettings>(settings);
  const [saving, setSaving] = useState(false);

  const toggleOffset = (val: WhatsAppReminderOffset) => {
    setForm((prev) => {
      const exists = prev.reminderOffsets.includes(val);
      if (exists && prev.reminderOffsets.length === 1) {
        return prev; // keep at least one selected
      }
      const next = exists
        ? prev.reminderOffsets.filter((x) => x !== val)
        : [...prev.reminderOffsets, val].sort((a, b) => a - b);
      return { ...prev, reminderOffsets: next };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiRequest('/api/admin/whatsapp/settings', {
        method: 'PUT',
        body: JSON.stringify({
          messagingMode: form.messagingMode || 'manual',
          automationEnabled: form.automationEnabled,
          welcomeEnabled: form.welcomeEnabled,
          feesReminderEnabled: form.feesReminderEnabled,
          reminderOffsets: form.reminderOffsets,
          sendTimeHHMM: form.sendTimeHHMM,
          timezone: form.timezone || 'Asia/Kolkata',
          ownerContactNumber: form.ownerContactNumber,
        }),
      });
      toast('success', 'WhatsApp automation settings saved');
      await onUpdated();
    } catch (err) {
      toast('error', 'Failed to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Master Automation Control</h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              Pause all automatic welcome messages and scheduled payment reminders immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, automationEnabled: !f.automationEnabled }))}
            className={`h-10 px-4 rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors ${
              form.automationEnabled
                ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-600/30'
                : 'bg-amber-500/20 text-amber-300 border border-amber-500/35 hover:bg-amber-500/30'
            }`}
          >
            {form.automationEnabled ? (
              <>
                <PlayCircle className="w-4 h-4" />
                Automation Active
              </>
            ) : (
              <>
                <PauseCircle className="w-4 h-4" />
                Automation Paused
              </>
            )}
          </button>
        </div>

        <div className="space-y-4">
          <label className="flex items-start justify-between gap-4 p-4 rounded-xl bg-[#0D0D10] border border-white/[0.08] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Automatic Welcome Message</p>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Sent once when a registration is approved and membership is activated (opted-in
                customers only).
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.welcomeEnabled}
              onChange={(e) => setForm((f) => ({ ...f, welcomeEnabled: e.target.checked }))}
              className="w-5 h-5 mt-0.5 accent-[#8B5CF6] shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 p-4 rounded-xl bg-[#0D0D10] border border-white/[0.08] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Automatic Fees & Renewal Reminder</p>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Stops automatically after full payment or renewal. Uses renewal wording when
                outstanding balance is zero.
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.feesReminderEnabled}
              onChange={(e) => setForm((f) => ({ ...f, feesReminderEnabled: e.target.checked }))}
              className="w-5 h-5 mt-0.5 accent-[#8B5CF6] shrink-0"
            />
          </label>
        </div>

        <div className="space-y-2.5">
          <p className="text-sm font-medium text-white">Reminder Timing</p>
          <p className="text-xs text-[#A1A1AA]">
            Default is one reminder on the due date. Enable additional reminders as needed.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {REMINDER_OFFSET_OPTIONS.map((opt) => {
              const checked = form.reminderOffsets.includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer text-xs transition-colors ${
                    checked
                      ? 'bg-[#8B5CF6]/12 border-[#8B5CF6]/60 text-white'
                      : 'bg-[#0D0D10] border-white/[0.08] text-zinc-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleOffset(opt.value)}
                    className="w-4 h-4 accent-[#8B5CF6]"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <InputField label="Message Sending Time" hint="Default: 09:00 AM">
            <input
              type="time"
              value={form.sendTimeHHMM}
              onChange={(e) => setForm((f) => ({ ...f, sendTimeHHMM: e.target.value }))}
              className={`${inputClass} tabular-nums`}
            />
          </InputField>

          <InputField label="Timezone">
            <input
              type="text"
              value={form.timezone}
              onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
              className={inputClass}
            />
          </InputField>

          <InputField label="Owner Contact Number">
            <input
              type="tel"
              value={form.ownerContactNumber}
              onChange={(e) => setForm((f) => ({ ...f, ownerContactNumber: e.target.value }))}
              placeholder="+91 98765 43210"
              className={`${inputClass} tabular-nums`}
            />
          </InputField>
        </div>

        <div className="pt-4 border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-2 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
