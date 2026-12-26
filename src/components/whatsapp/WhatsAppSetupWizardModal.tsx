import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { WhatsAppConnection, WhatsAppPublicEnvStatus } from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { evaluateWhatsAppSetupSteps } from '../../lib/whatsappLogic.ts';
import { useToast } from '../../context/ToastContext.tsx';

interface Props {
  open: boolean;
  connection: WhatsAppConnection;
  envStatus: WhatsAppPublicEnvStatus;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onUseManualMode?: () => void;
}

export function WhatsAppSetupWizardModal({
  open,
  connection,
  envStatus,
  onClose,
  onUpdated,
  onUseManualMode,
}: Props) {
  const { toast } = useToast();
  const [testing, setTesting] = useState(false);
  const [rotating, setRotating] = useState(false);

  if (!open) return null;

  const steps = evaluateWhatsAppSetupSteps({
    metaAppIdConfigured: envStatus.metaAppIdConfigured,
    metaAppSecretConfigured: envStatus.metaAppSecretConfigured,
    metaEmbeddedSignupConfigIdConfigured: envStatus.metaEmbeddedSignupConfigIdConfigured,
    webhookVerifyTokenConfigured: envStatus.webhookVerifyTokenConfigured,
    webhookUrlHint: envStatus.webhookUrlHint,
    connectionStatus: connection.status,
    credentialSource: connection.credentialSource,
    hasPhoneNumberId: Boolean(connection.phoneNumberId),
  });

  const completedCount = steps.filter((s) => s.status === 'completed').length;

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast('success', `${label} copied`);
    } catch {
      toast('error', `Could not copy ${label}`);
    }
  };

  const handleRegenerateVerifyToken = async () => {
    setRotating(true);
    try {
      await apiRequest('/api/admin/whatsapp/webhook-token/regenerate', { method: 'POST' });
      toast('success', 'New webhook verify token generated', 'Update it in your Meta App Webhook settings.');
      await onUpdated();
    } catch (err) {
      toast('error', 'Could not regenerate token', err instanceof Error ? err.message : undefined);
    } finally {
      setRotating(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      const res = await apiRequest<{ ok: boolean; error?: string }>('/api/admin/whatsapp/health', {
        method: 'POST',
      });
      if (res.ok) {
        toast('success', 'WhatsApp Cloud API verified and connected');
      } else {
        toast('info', 'Not connected yet', res.error || 'Complete the pending setup steps below.');
      }
      await onUpdated();
    } catch (err) {
      toast('error', 'Connection test failed', err instanceof Error ? err.message : undefined);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-setup-wizard-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#151518] border border-white/12 overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-white/[0.08] shrink-0">
          <div>
            <h3 id="wa-setup-wizard-title" className="font-display text-lg font-bold text-white">
              Meta WhatsApp Cloud API Setup Wizard
            </h3>
            <p className="text-xs text-[#A1A1AA] mt-1">
              {completedCount} of {steps.length} setup steps completed · Official Meta Embedded
              Signup (zero manual token pasting needed after app setup)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="p-1 rounded-lg text-[#A1A1AA] hover:text-white hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto px-6 py-5 space-y-5">
          {/* App vs Customer Credential Split */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#0D0D10] border border-amber-500/25 p-4 space-y-2">
              <p className="font-semibold text-amber-300">
                1. Required BEFORE Embedded Signup (App Secrets)
              </p>
              <p className="text-[#A1A1AA]">
                Add these 3 values once in Settings → Secrets (or hosting environment variables):
              </p>
              <div className="space-y-1 pt-1 font-mono text-[11px]">
                {[
                  { key: 'META_APP_ID', ok: envStatus.metaAppIdConfigured },
                  { key: 'META_APP_SECRET', ok: envStatus.metaAppSecretConfigured },
                  { key: 'META_EMBEDDED_SIGNUP_CONFIG_ID', ok: envStatus.metaEmbeddedSignupConfigIdConfigured },
                ].map((v) => (
                  <div key={v.key} className="flex items-center justify-between gap-2">
                    <span className="text-zinc-200 truncate">{v.key}</span>
                    <span className={v.ok ? 'text-emerald-400 shrink-0' : 'text-amber-400 shrink-0'}>
                      {v.ok ? 'Set' : 'Missing'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#0D0D10] border border-emerald-500/20 p-4 space-y-2">
              <p className="font-semibold text-emerald-300">
                2. Retrieved AUTOMATICALLY After Signup
              </p>
              <p className="text-[#A1A1AA]">
                You do NOT need to enter these before connecting. Embedded Signup fetches & encrypts
                them securely on the backend:
              </p>
              <div className="space-y-1 pt-1 font-mono text-[11px]">
                {[
                  {
                    key: 'Access Token',
                    ok: connection.credentialSource === 'embedded_signup' || envStatus.envAccessTokenConfigured,
                  },
                  {
                    key: 'Phone Number ID',
                    ok: Boolean(connection.phoneNumberId) || envStatus.envPhoneNumberIdConfigured,
                  },
                  {
                    key: 'WhatsApp Business Account ID',
                    ok: Boolean(connection.wabaId) || envStatus.envWabaIdConfigured,
                  },
                ].map((v) => (
                  <div key={v.key} className="flex items-center justify-between gap-2">
                    <span className="text-zinc-300 truncate">{v.key}</span>
                    <span className={v.ok ? 'text-emerald-400 shrink-0' : 'text-zinc-500 shrink-0'}>
                      {v.ok ? 'Ready' : 'Auto on connect'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Webhook Callback & Auto-Generated Verify Token */}
          <div className="rounded-xl bg-[#0D0D10] border border-white/[0.08] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-white">Webhook Configuration Details</p>
              <span className="text-[11px] text-emerald-400">
                Verify Token:{' '}
                {envStatus.webhookVerifyTokenSource === 'env'
                  ? 'From Environment Secret'
                  : envStatus.webhookVerifyTokenSource === 'generated'
                    ? 'Auto-Generated & Stored Securely'
                    : 'Not Ready'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-[#A1A1AA] w-28 shrink-0">Callback URL</span>
                <code className="flex-1 min-w-0 truncate rounded-lg bg-[#151518] border border-white/[0.08] px-3 py-2 font-mono text-[11px] text-[#A78BFA]">
                  {envStatus.webhookUrlHint}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue('Callback URL', envStatus.webhookUrlHint)}
                  className="h-8 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-[#A1A1AA] w-28 shrink-0">Verify Token</span>
                <code className="flex-1 min-w-0 truncate rounded-lg bg-[#151518] border border-white/[0.08] px-3 py-2 font-mono text-[11px] text-zinc-200">
                  {envStatus.webhookVerifyTokenForAdmin || 'Configured on server'}
                </code>
                <div className="flex items-center gap-1.5 shrink-0">
                  {envStatus.webhookVerifyTokenForAdmin && (
                    <button
                      type="button"
                      onClick={() => copyValue('Verify Token', envStatus.webhookVerifyTokenForAdmin)}
                      className="h-8 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  )}
                  {envStatus.webhookVerifyTokenSource !== 'env' && (
                    <button
                      type="button"
                      onClick={handleRegenerateVerifyToken}
                      disabled={rotating}
                      className="h-8 px-3 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {rotating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Rotate
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                In Meta App Dashboard → WhatsApp → Configuration → Webhooks, paste both values and
                subscribe to the <code className="text-zinc-200">messages</code> webhook field.
              </p>
            </div>
          </div>

          {/* 7-Step Checklist */}
          <div className="space-y-2.5">
            {steps.map((step, index) => {
              const done = step.status === 'completed';
              return (
                <div
                  key={step.id}
                  className={`rounded-xl border p-4 flex items-start gap-3.5 ${
                    done
                      ? 'bg-emerald-500/[0.04] border-emerald-500/20'
                      : 'bg-[#0D0D10] border-white/[0.08]'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-5 h-5 text-amber-400/80 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">
                        {index + 1}. {step.title}
                      </p>
                      <span
                        className={`text-[11px] font-medium ${
                          done ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {done ? 'Completed' : 'Pending'}
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A1AA] leading-relaxed">{step.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-zinc-400">{step.detail}</p>
                      <a
                        href={step.docUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] font-medium text-[#A78BFA] hover:text-white inline-flex items-center gap-1 shrink-0"
                      >
                        {step.docLabel}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[#121216]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              )}
              Test Connection
            </button>
            {onUseManualMode && (
              <button
                type="button"
                onClick={() => {
                  onUseManualMode();
                  onClose();
                }}
                className="h-9 px-3.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Use Free Manual WhatsApp Mode Instead
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
