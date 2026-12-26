import { useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  UploadCloud,
  X,
} from 'lucide-react';
import type { WhatsAppTemplate } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import {
  COUNTRY_CODE_OPTIONS,
  renderWhatsAppTemplate,
  SAMPLE_PREVIEW_VARIABLES,
  WHATSAPP_VARIABLES,
} from '../../lib/whatsappLogic.ts';
import { InputField, inputClass, selectClass, textareaClass } from '../BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

const QUICK_EMOJIS = ['🏋️‍♂️', '🏋️', '💪', '💜', '🆔', '📅', '📆', '💰', '✅', '💳', '📋', '📞', '⏳', '🔥'];

const APPROVAL_STYLES: Record<WhatsAppTemplate['approvalStatus'], string> = {
  Approved: 'text-emerald-400',
  'Pending Approval': 'text-amber-400',
  Rejected: 'text-rose-400',
  Draft: 'text-[#A1A1AA]',
};

interface Props {
  templates: WhatsAppTemplate[];
  ownerContactNumber: string;
  onUpdated: () => Promise<void>;
}

export function WhatsAppTemplatesTab({ templates, ownerContactNumber, onUpdated }: Props) {
  const { toast } = useToast();
  const [activeId, setActiveId] = useState<string>(templates[0]?.id || 'tpl-welcome');
  const active = templates.find((t) => t.id === activeId) || templates[0];

  const [draftName, setDraftName] = useState(active?.name || '');
  const [draftBody, setDraftBody] = useState(active?.body || '');
  const [draftEnabled, setDraftEnabled] = useState(active?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testCountryCode, setTestCountryCode] = useState('+91');
  const [testNumber, setTestNumber] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const selectTemplate = (tpl: WhatsAppTemplate) => {
    setActiveId(tpl.id);
    setDraftName(tpl.name);
    setDraftBody(tpl.body);
    setDraftEnabled(tpl.enabled);
  };

  const insertAtCursor = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraftBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? draftBody.length;
    const end = el.selectionEnd ?? draftBody.length;
    const next = draftBody.slice(0, start) + token + draftBody.slice(end);
    setDraftBody(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const previewText = useMemo(
    () =>
      renderWhatsAppTemplate(draftBody, {
        ...SAMPLE_PREVIEW_VARIABLES,
        gym_contact_number: ownerContactNumber || SAMPLE_PREVIEW_VARIABLES.gym_contact_number,
      }),
    [draftBody, ownerContactNumber],
  );

  if (!active) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ template: WhatsAppTemplate }>(
        `/api/admin/whatsapp/templates/${active.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            name: draftName,
            body: draftBody,
            enabled: draftEnabled,
          }),
        },
      );
      toast(
        'success',
        'Template saved',
        res.template.approvalStatus === 'Pending Approval'
          ? 'Updated draft saved. Previous approved version stays active until Meta approves.'
          : 'Saved to database. Submit to Meta for template approval before business-initiated sending.',
      );
      await onUpdated();
    } catch (err) {
      toast('error', 'Failed to save template', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await apiRequest<{ template: WhatsAppTemplate }>(
        `/api/admin/whatsapp/templates/${active.id}/reset`,
        { method: 'POST' },
      );
      setDraftBody(res.template.body);
      toast('info', 'Reset to default template wording');
      await onUpdated();
    } catch (err) {
      toast('error', 'Reset failed', err instanceof Error ? err.message : undefined);
    } finally {
      setResetting(false);
    }
  };

  const handleSubmitMeta = async () => {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ template: WhatsAppTemplate }>(
        `/api/admin/whatsapp/templates/${active.id}/submit`,
        { method: 'POST' },
      );
      toast('success', `Submitted to Meta (${res.template.approvalStatus})`);
      await onUpdated();
    } catch (err) {
      toast('error', 'Meta submission failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncStatus = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{ template: WhatsAppTemplate }>(
        `/api/admin/whatsapp/templates/${active.id}/sync`,
        { method: 'POST' },
      );
      toast('success', `Approval status synced: ${res.template.approvalStatus}`);
      await onUpdated();
    } catch (err) {
      toast('error', 'Status sync failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSyncing(false);
    }
  };

  const handleSendTest = async () => {
    setSendingTest(true);
    try {
      await apiRequest('/api/admin/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({
          countryCode: testCountryCode,
          recipientNumber: testNumber,
          templateId: active.id,
        }),
      });
      toast('success', 'Test template sent to authorized recipient');
      setTestOpen(false);
      setTestNumber('');
      await onUpdated();
    } catch (err) {
      toast('error', 'Test send failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Category Selector */}
      <div className="flex flex-wrap gap-2">
        {templates.map((tpl) => {
          const isSelected = tpl.id === active.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => selectTemplate(tpl)}
              className={`h-10 px-4 rounded-lg text-xs font-medium transition-colors border inline-flex items-center gap-2 ${
                isSelected
                  ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                  : 'bg-[#151518] border-white/[0.08] text-[#A1A1AA] hover:text-white'
              }`}
            >
              <span>{tpl.name}</span>
              <span className={`text-[11px] ${APPROVAL_STYLES[tpl.approvalStatus]}`}>
                · {tpl.approvalStatus}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Editor Panel */}
        <div className="xl:col-span-7 rounded-xl bg-[#151518] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Edit Template</h3>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Meta template name:{' '}
                <span className="font-mono text-zinc-200">{active.metaTemplateName}</span> · v
                {active.version}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={draftEnabled}
                onChange={(e) => setDraftEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#8B5CF6]"
              />
              {draftEnabled ? 'Template Enabled' : 'Template Disabled'}
            </label>
          </div>

          <InputField label="Template Name">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              className={inputClass}
            />
          </InputField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Insert Dynamic Variable</span>
              <span className={`text-xs font-medium ${APPROVAL_STYLES[active.approvalStatus]}`}>
                Status: {active.approvalStatus}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WHATSAPP_VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertAtCursor(`{{${v}}}`)}
                  className="px-2 py-1 rounded-md bg-[#0D0D10] hover:bg-[#8B5CF6]/20 border border-white/[0.08] font-mono text-[11px] text-[#C4B5FD] transition-colors"
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-zinc-300 block">Quick Emojis</span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertAtCursor(emoji)}
                  className="w-8 h-8 rounded-md bg-[#0D0D10] hover:bg-white/10 border border-white/[0.08] text-sm transition-colors"
                  aria-label={`Insert ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <InputField label="Message Text">
            <textarea
              ref={textareaRef}
              rows={13}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              className={`${textareaClass} font-sans text-sm leading-relaxed`}
            />
          </InputField>

          {active.approvalStatus === 'Pending Approval' && active.approvedBody && (
            <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
              Your previous approved version remains active for live sends until Meta approves this
              updated draft.
            </p>
          )}
          {active.rejectionReason && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              Meta rejection reason: {active.rejectionReason}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Changes
            </button>
            <button
              type="button"
              onClick={handleSubmitMeta}
              disabled={submitting}
              className="h-10 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              Submit to Meta
            </button>
            <button
              type="button"
              onClick={handleSyncStatus}
              disabled={syncing}
              className="h-10 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 text-[#8B5CF6]" />}
              Check Approval
            </button>
            <button
              type="button"
              onClick={() => setTestOpen(true)}
              className="h-10 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5 text-emerald-400" />
              Send Test
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              className="h-10 px-3.5 rounded-lg border border-white/10 hover:bg-white/5 text-xs text-[#A1A1AA] hover:text-white inline-flex items-center gap-1.5 ml-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </button>
          </div>
        </div>

        {/* Live WhatsApp-Style Preview */}
        <div className="xl:col-span-5 rounded-xl bg-[#151518] border border-white/[0.08] p-5 sm:p-6 space-y-4 sticky top-20">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">Live Preview</h3>
            <span className="text-[11px] font-medium text-amber-300">Sample Preview Data</span>
          </div>

          <div className="rounded-2xl overflow-hidden border border-white/[0.08] bg-[#0B141A]">
            <div className="bg-[#1F2C34] px-4 py-3 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-[#8B5CF6] flex items-center justify-center font-display text-xs font-bold text-white">
                MG
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white truncate">MUFSA GYM</p>
                <p className="text-[11px] text-emerald-400">Official Business Account</p>
              </div>
            </div>
            <div className="p-4">
              <div className="rounded-lg rounded-tl-none bg-[#202C33] px-3.5 py-2.5 text-[13px] text-[#E9EDEF] whitespace-pre-wrap leading-relaxed shadow">
                {previewText}
                <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-[#8696A0]">
                  <span>09:00 AM</span>
                  <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                </div>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[#A1A1AA]">
            Values shown above use fictional preview data only. Live messages substitute each
            member&apos;s actual database details and Meta-approved template parameters.
          </p>
        </div>
      </div>

      {/* Send Test Modal */}
      {testOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-white">Test Template Send</h3>
              <button type="button" onClick={() => setTestOpen(false)} aria-label="Close">
                <X className="w-5 h-5 text-[#A1A1AA]" />
              </button>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Sends <strong>{active.name}</strong> with preview data to an authorized test number via
              Meta Cloud API.
            </p>
            <InputField label="Authorized Test Recipient" required>
              <div className="flex gap-2 min-w-0">
                <select
                  aria-label="Test country code"
                  value={testCountryCode}
                  onChange={(e) => setTestCountryCode(e.target.value)}
                  className="h-11 w-24 shrink-0 rounded-lg bg-[#0D0D10] border border-white/12 px-2.5 text-sm text-white tabular-nums focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20 transition-colors"
                >
                  {COUNTRY_CODE_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  value={testNumber}
                  onChange={(e) => setTestNumber(e.target.value)}
                  placeholder="9876543210"
                  className="h-11 flex-1 min-w-0 rounded-lg bg-[#0D0D10] border border-white/12 px-3.5 text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20 transition-colors"
                />
              </div>
            </InputField>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTestOpen(false)}
                className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendTest}
                disabled={sendingTest}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {sendingTest && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Send Test Message
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
