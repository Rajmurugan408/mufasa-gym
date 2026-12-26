import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCw,
  Send,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import type {
  WhatsAppConnection,
  WhatsAppPublicEnvStatus,
} from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { COUNTRY_CODE_OPTIONS } from '../../lib/whatsappLogic.ts';
import { InputField } from '../BrandUI.tsx';
import { WhatsAppSetupWizardModal } from './WhatsAppSetupWizardModal.tsx';
import { useToast } from '../../context/ToastContext.tsx';

declare global {
  interface Window {
    FB?: {
      init: (params: { appId: string; cookie: boolean; xfbml: boolean; version: string }) => void;
      login: (
        callback: (response: { authResponse?: { code?: string } }) => void,
        options: {
          config_id: string;
          response_type: string;
          override_default_response_type: boolean;
          extras: Record<string, unknown>;
        },
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

interface Props {
  connection: WhatsAppConnection;
  envStatus: WhatsAppPublicEnvStatus;
  compact?: boolean;
  onUpdated: () => Promise<void> | void;
  onUseManualMode?: () => void;
}

export function WhatsAppConnectionCard({
  connection,
  envStatus,
  compact = false,
  onUpdated,
  onUseManualMode,
}: Props) {
  const { toast } = useToast();
  const [connecting, setConnecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testCountryCode, setTestCountryCode] = useState('+91');
  const [testNumber, setTestNumber] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  const isConnected = connection.status === 'connected';
  const isPending = connection.status === 'pending_verification';
  const isExpired = connection.status === 'token_expired';
  const isError = connection.status === 'error';
  const isDisconnected = connection.status === 'disconnected';
  const needsReconnect = isExpired || isError || isDisconnected;

  // Listen for Meta Embedded Signup session events (FINISH / CANCEL / ERROR)
  const attachSignupListener = useCallback(() => {
    const bag = { wabaId: '', phoneNumberId: '', lastError: '', cancelled: false };
    const handler = (event: MessageEvent) => {
      if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
        const ev = String(data?.event || '');
        if (
          ev === 'FINISH' ||
          ev === 'FINISH_ONLY_WABA' ||
          ev === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
        ) {
          bag.phoneNumberId = String(data.data?.phone_number_id || '');
          bag.wabaId = String(data.data?.waba_id || '');
        } else if (ev === 'CANCEL') {
          bag.cancelled = true;
        } else if (ev === 'ERROR') {
          bag.lastError = String(data.data?.error_message || 'Meta reported an onboarding error.');
        }
      } catch {
        // ignore unrelated postMessages
      }
    };
    window.addEventListener('message', handler);
    return {
      bag,
      cleanup: () => window.removeEventListener('message', handler),
    };
  }, []);

  const ensureFbSdkLoaded = useCallback(async (appId: string): Promise<boolean> => {
    if (window.FB) {
      window.FB.init({ appId, cookie: true, xfbml: false, version: 'v21.0' });
      return true;
    }
    return new Promise((resolve) => {
      const existing = document.getElementById('meta-fb-sdk');
      const timer = window.setTimeout(() => resolve(false), 10_000);
      window.fbAsyncInit = () => {
        window.clearTimeout(timer);
        if (window.FB) {
          window.FB.init({ appId, cookie: true, xfbml: false, version: 'v21.0' });
          resolve(true);
        } else {
          resolve(false);
        }
      };
      if (existing) return;
      const script = document.createElement('script');
      script.id = 'meta-fb-sdk';
      script.async = true;
      script.defer = true;
      script.crossOrigin = 'anonymous';
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      document.body.appendChild(script);
    });
  }, []);

  useEffect(() => {
    if (!envStatus.embeddedSignupReady || !envStatus.metaAppId) return;
    void ensureFbSdkLoaded(envStatus.metaAppId);
  }, [envStatus.embeddedSignupReady, envStatus.metaAppId, ensureFbSdkLoaded]);

  const handleConnect = async () => {
    if (!envStatus.embeddedSignupReady) {
      if (envStatus.cloudApiReady) {
        await handleHealthCheck();
      } else {
        setWizardOpen(true);
      }
      return;
    }

    setConnecting(true);
    const sdkReady = await ensureFbSdkLoaded(envStatus.metaAppId);
    if (!sdkReady || !window.FB) {
      setConnecting(false);
      toast(
        'error',
        'Could not load Meta Embedded Signup SDK',
        'Check internet access or popup/tracker blockers and retry.',
      );
      return;
    }

    const tracker = attachSignupListener();
    try {
      window.FB.login(
        (response) => {
          const code = response?.authResponse?.code;
          if (!code) {
            tracker.cleanup();
            setConnecting(false);
            if (tracker.bag.lastError) {
              toast('error', 'Meta Embedded Signup error', tracker.bag.lastError);
            } else {
              toast('info', 'WhatsApp signup was cancelled');
            }
            return;
          }
          void apiRequest<{ connection: WhatsAppConnection; webhookWarning?: string }>(
            '/api/admin/whatsapp/connect/exchange',
            {
              method: 'POST',
              body: JSON.stringify({
                code,
                phoneNumberId: tracker.bag.phoneNumberId,
                wabaId: tracker.bag.wabaId,
              }),
            },
          )
            .then(async (res) => {
              if (res.webhookWarning) {
                toast('info', 'WhatsApp Business connected', res.webhookWarning);
              } else {
                toast('success', 'WhatsApp Business connected and verified');
              }
              await onUpdated();
            })
            .catch((err) => {
              toast(
                'error',
                'Could not complete WhatsApp connection',
                err instanceof Error ? err.message : undefined,
              );
            })
            .finally(() => {
              tracker.cleanup();
              setConnecting(false);
            });
        },
        {
          config_id: envStatus.metaEmbeddedSignupConfigId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            featureType: '',
            sessionInfoVersion: '2',
          },
        },
      );
    } catch {
      tracker.cleanup();
      setConnecting(false);
      toast('error', 'Unable to open Meta Embedded Signup popup');
    }
  };

  const handleHealthCheck = async () => {
    setChecking(true);
    try {
      const res = await apiRequest<{ ok: boolean; error?: string }>('/api/admin/whatsapp/health', {
        method: 'POST',
      });
      if (res.ok) {
        toast('success', 'WhatsApp Cloud API verified and connected');
      } else {
        toast('error', 'Verification failed', res.error);
      }
      await onUpdated();
    } catch (err) {
      toast('error', 'Health check failed', err instanceof Error ? err.message : undefined);
    } finally {
      setChecking(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await apiRequest('/api/admin/whatsapp/disconnect', { method: 'POST' });
      toast('info', 'WhatsApp Business disconnected');
      setDisconnectOpen(false);
      await onUpdated();
    } catch (err) {
      toast('error', 'Disconnect failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSendTest = async () => {
    if (!testNumber.trim()) {
      toast('error', 'Enter an authorized test WhatsApp number');
      return;
    }
    setSendingTest(true);
    try {
      const res = await apiRequest<{ ok: boolean; wamid?: string }>('/api/admin/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({
          countryCode: testCountryCode,
          recipientNumber: testNumber,
        }),
      });
      toast('success', 'Test message accepted by Meta', res.wamid ? `ID: ${res.wamid}` : undefined);
      setTestOpen(false);
      setTestNumber('');
      await onUpdated();
    } catch (err) {
      toast('error', 'Test message failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingTest(false);
    }
  };

  const statusText = isConnected
    ? 'Connected'
    : isPending
      ? 'Pending Verification'
      : isExpired
        ? 'Token Expired'
        : isError
          ? 'Connection Error'
          : isDisconnected
            ? 'Disconnected'
            : 'Not Connected';

  const statusColor = isConnected
    ? 'text-emerald-400'
    : isPending
      ? 'text-amber-400'
      : isExpired || isError
        ? 'text-rose-400'
        : 'text-[#A1A1AA]';

  return (
    <>
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-base font-semibold text-white">
                  WhatsApp Business Cloud API
                </h2>
                <span className={`text-xs font-medium inline-flex items-center gap-1.5 ${statusColor}`}>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isConnected
                        ? 'bg-emerald-400'
                        : isPending
                          ? 'bg-amber-400'
                          : isExpired || isError
                            ? 'bg-rose-400'
                            : 'bg-zinc-500'
                    }`}
                  />
                  Status: {statusText}
                </span>
              </div>

              {isConnected ? (
                <div className="text-xs text-zinc-300 space-y-0.5">
                  <p>
                    Business Name:{' '}
                    <span className="text-white font-medium">{connection.businessName || 'MUFSA GYM'}</span>
                  </p>
                  <p className="tabular-nums">
                    Phone Number:{' '}
                    <span className="text-white font-mono">
                      {connection.displayPhoneNumber || connection.phoneNumberId}
                    </span>
                    {connection.qualityRating && (
                      <span className="text-[#A1A1AA] ml-2">· Quality: {connection.qualityRating}</span>
                    )}
                  </p>
                  {connection.lastError && (
                    <p className="text-amber-400">{connection.lastError}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#A1A1AA] max-w-2xl">
                  {connection.lastError
                    ? connection.lastError
                    : envStatus.embeddedSignupReady
                      ? 'Meta Embedded Signup is ready. Click Connect WhatsApp to authorize your Facebook Business account and pick your WhatsApp Business number.'
                      : envStatus.cloudApiReady
                        ? 'Server Cloud API credentials detected. Verify your phone number with Meta Cloud API to activate automated sending.'
                        : `App-level setup pending (${envStatus.missingForEmbeddedSignup.join(', ')}). Open Setup Wizard for exact steps, or use Free Manual WhatsApp Mode immediately.`}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isConnected ? (
              <>
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connecting}
                  className="h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {connecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[#8B5CF6]" />
                  )}
                  Change Number
                </button>
                <button
                  type="button"
                  onClick={() => setTestOpen(true)}
                  className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Test Message
                </button>
                <button
                  type="button"
                  onClick={() => setDisconnectOpen(true)}
                  className="h-9 px-3.5 rounded-lg border border-rose-500/30 hover:bg-rose-500/10 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </>
            ) : (
              <>
                {envStatus.cloudApiReady && (
                  <button
                    type="button"
                    onClick={handleHealthCheck}
                    disabled={checking}
                    className="h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {checking ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    Verify Connection
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWizardOpen(true)}
                  className="h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/10 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#A78BFA]" />
                  Setup Wizard
                </button>
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connecting}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {connecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : needsReconnect ? (
                    <RotateCw className="w-3.5 h-3.5" />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" />
                  )}
                  {needsReconnect ? 'Reconnect' : 'Connect WhatsApp'}
                </button>
                {compact && (
                  <Link
                    to="/admin/whatsapp"
                    className="h-9 px-3.5 rounded-lg border border-white/10 hover:bg-white/5 text-xs text-zinc-200 inline-flex items-center gap-1.5"
                  >
                    Manage
                  </Link>
                )}
              </>
            )}
          </div>
        </div>

        {/* Non-compact split readiness checklist: App secrets vs Auto-retrieved credentials */}
        {!compact && (
          <div className="mt-6 pt-5 border-t border-white/[0.08] space-y-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-2">
                App Setup Credentials (required before Embedded Signup)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {[
                  { label: 'META_APP_ID', ok: envStatus.metaAppIdConfigured },
                  { label: 'META_APP_SECRET', ok: envStatus.metaAppSecretConfigured },
                  { label: 'META_EMBEDDED_SIGNUP_CONFIG_ID', ok: envStatus.metaEmbeddedSignupConfigIdConfigured },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-[11px] text-zinc-200 truncate">{item.label}</span>
                    {item.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-2">
                Business Connection & Webhook (obtained automatically via Embedded Signup / server)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  {
                    label: 'ACCESS_TOKEN',
                    ok: envStatus.envAccessTokenConfigured || connection.credentialSource === 'embedded_signup',
                  },
                  {
                    label: 'PHONE_NUMBER_ID',
                    ok: envStatus.envPhoneNumberIdConfigured || Boolean(connection.phoneNumberId),
                  },
                  {
                    label: 'WABA_ID',
                    ok: envStatus.envWabaIdConfigured || Boolean(connection.wabaId),
                  },
                  {
                    label: 'WEBHOOK_VERIFY_TOKEN',
                    ok: envStatus.webhookVerifyTokenConfigured,
                    hint: envStatus.webhookVerifyTokenSource === 'generated' ? 'Auto' : undefined,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg bg-[#0D0D10] border border-white/[0.06] px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-[11px] text-zinc-300 truncate">{item.label}</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {item.hint && (
                        <span className="text-[10px] text-emerald-400">{item.hint}</span>
                      )}
                      {item.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <span className="text-[10px] text-zinc-500">Auto</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Disconnect Confirmation Modal */}
      {disconnectOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-white">Disconnect WhatsApp Business?</h3>
              <button type="button" onClick={() => setDisconnectOpen(false)} aria-label="Close">
                <X className="w-5 h-5 text-[#A1A1AA]" />
              </button>
            </div>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              This removes the active WhatsApp Business connection from MUFSA GYM and pauses
              automatic message delivery until you reconnect a verified phone number. Customer
              consent records and message history remain preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDisconnectOpen(false)}
                className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {disconnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirm Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send Test Message Modal */}
      {testOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-white">Send Test WhatsApp Message</h3>
              <button type="button" onClick={() => setTestOpen(false)} aria-label="Close">
                <X className="w-5 h-5 text-[#A1A1AA]" />
              </button>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Sends a real message via Meta WhatsApp Cloud API to an authorized test recipient. Never
              enter real customer numbers for testing.
            </p>
            <InputField label="Authorized Test Number" required>
              <div className="flex gap-2 min-w-0">
                <select
                  aria-label="Test recipient country code"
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
                  placeholder="e.g. 9876543210"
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

      {/* Interactive 7-Step Setup Wizard Modal */}
      <WhatsAppSetupWizardModal
        open={wizardOpen}
        connection={connection}
        envStatus={envStatus}
        onClose={() => setWizardOpen(false)}
        onUpdated={onUpdated}
        onUseManualMode={onUseManualMode}
      />
    </>
  );
}
