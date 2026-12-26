import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  StoredWhatsAppSecret,
  WhatsAppPublicEnvStatus,
} from '../types/gym.ts';
import { toMetaRecipientDigits } from '../lib/whatsappLogic.ts';

const GRAPH_API_BASE = 'https://graph.facebook.com/v21.0';
const LOCAL_KEY_FILE = path.resolve(process.cwd(), 'data', '.wa-key');

let cachedFallbackKey: Buffer | null = null;

/**
 * Returns the AES-256-GCM key used to encrypt Embedded Signup tokens at rest.
 * Priority: WHATSAPP_TOKEN_ENCRYPTION_KEY -> SESSION_SECRET -> persisted local CSPRNG key file.
 * Persisting the random fallback key (mode 0600, gitignored) ensures tokens survive restarts.
 */
function getEncryptionKey(): Buffer {
  const configured = (process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY || '').trim();
  if (configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    return crypto.createHash('sha256').update(sessionSecret).digest();
  }
  if (cachedFallbackKey) return cachedFallbackKey;

  try {
    if (fs.existsSync(LOCAL_KEY_FILE)) {
      const hex = fs.readFileSync(LOCAL_KEY_FILE, 'utf8').trim();
      if (/^[a-fA-F0-9]{64}$/.test(hex)) {
        cachedFallbackKey = Buffer.from(hex, 'hex');
        return cachedFallbackKey;
      }
    }
    const dir = path.dirname(LOCAL_KEY_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(LOCAL_KEY_FILE, generated.toString('hex'), { mode: 0o600, encoding: 'utf8' });
    cachedFallbackKey = generated;
    return generated;
  } catch {
    cachedFallbackKey = crypto.randomBytes(32);
    return cachedFallbackKey;
  }
}

export function encryptToken(connectionId: string, token: string): StoredWhatsAppSecret {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    connectionId,
    encryptedAccessToken: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptToken(secret: StoredWhatsAppSecret | null | undefined): string | null {
  if (!secret || !secret.encryptedAccessToken || !secret.iv || !secret.authTag) return null;
  try {
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(secret.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(secret.encryptedAccessToken, 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

export function getEffectiveWebhookVerifyToken(generatedToken?: string): {
  token: string;
  source: 'env' | 'generated' | 'none';
} {
  const envToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();
  if (envToken && !envToken.startsWith('MY_') && !envToken.includes('your_')) {
    return { token: envToken, source: 'env' };
  }
  const gen = (generatedToken || '').trim();
  if (gen) {
    return { token: gen, source: 'generated' };
  }
  return { token: '', source: 'none' };
}

export function getWhatsAppPublicEnvStatus(
  generatedWebhookVerifyToken?: string,
  includeVerifyTokenForAdmin = false,
): WhatsAppPublicEnvStatus {
  const metaAppId = (process.env.META_APP_ID || '').trim();
  const metaConfigId = (process.env.META_EMBEDDED_SIGNUP_CONFIG_ID || '').trim();
  const metaAppSecret = (process.env.META_APP_SECRET || '').trim();
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const wabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  const effectiveWebhook = getEffectiveWebhookVerifyToken(generatedWebhookVerifyToken);

  const isReal = (v: string) => Boolean(v) && !v.startsWith('MY_') && !v.includes('your_');

  const metaAppIdOk = isReal(metaAppId);
  const metaConfigIdOk = isReal(metaConfigId);
  const metaAppSecretOk = isReal(metaAppSecret);
  const accessTokenOk = isReal(accessToken);
  const phoneNumberIdOk = isReal(phoneNumberId);
  const wabaIdOk = isReal(wabaId);

  const missingForEmbeddedSignup: string[] = [];
  if (!metaAppIdOk) missingForEmbeddedSignup.push('META_APP_ID');
  if (!metaAppSecretOk) missingForEmbeddedSignup.push('META_APP_SECRET');
  if (!metaConfigIdOk) missingForEmbeddedSignup.push('META_EMBEDDED_SIGNUP_CONFIG_ID');

  const appUrl =
    process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
      ? process.env.APP_URL.replace(/\/$/, '')
      : '';

  return {
    metaAppIdConfigured: metaAppIdOk,
    metaAppId: metaAppIdOk ? metaAppId : '',
    metaEmbeddedSignupConfigIdConfigured: metaConfigIdOk,
    metaEmbeddedSignupConfigId: metaConfigIdOk ? metaConfigId : '',
    metaAppSecretConfigured: metaAppSecretOk,
    envAccessTokenConfigured: accessTokenOk,
    envPhoneNumberIdConfigured: phoneNumberIdOk,
    envWabaIdConfigured: wabaIdOk,
    webhookVerifyTokenConfigured: effectiveWebhook.source !== 'none',
    webhookVerifyTokenSource: effectiveWebhook.source,
    webhookVerifyTokenForAdmin: includeVerifyTokenForAdmin ? effectiveWebhook.token : '',
    webhookUrlHint: appUrl ? `${appUrl}/api/webhooks/whatsapp` : '/api/webhooks/whatsapp',
    embeddedSignupReady: missingForEmbeddedSignup.length === 0,
    cloudApiReady: accessTokenOk && phoneNumberIdOk,
    missingForEmbeddedSignup,
    webhookSubscriptionReady: metaAppSecretOk && effectiveWebhook.source !== 'none',
  };
}

export interface ResolvedMetaCredentials {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  source: 'env' | 'embedded_signup';
}

export function resolveMetaCredentials(
  storedPhoneNumberId: string,
  storedWabaId: string,
  storedSecret: StoredWhatsAppSecret | null | undefined,
): ResolvedMetaCredentials | null {
  // Prefer Embedded Signup connection when stored & valid; env vars act as direct fallback/override
  const decrypted = decryptToken(storedSecret);
  if (decrypted && storedPhoneNumberId) {
    return {
      accessToken: decrypted,
      phoneNumberId: storedPhoneNumberId,
      wabaId: storedWabaId,
      source: 'embedded_signup',
    };
  }

  const envToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const envPhoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const envWabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  if (
    envToken &&
    envPhoneId &&
    !envToken.startsWith('MY_') &&
    !envPhoneId.startsWith('MY_')
  ) {
    return {
      accessToken: envToken,
      phoneNumberId: envPhoneId,
      wabaId: envWabaId || storedWabaId,
      source: 'env',
    };
  }

  return null;
}

export interface MetaApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data?: T;
  errorCode?: string;
  errorMessage?: string;
  isRateLimited?: boolean;
  isTokenExpired?: boolean;
}

async function metaFetch<T = Record<string, unknown>>(
  pathSegment: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    accessToken?: string;
    body?: unknown;
  } = {},
): Promise<MetaApiResult<T>> {
  const url = `${GRAPH_API_BASE}${pathSegment.startsWith('/') ? pathSegment : `/${pathSegment}`}`;
  const headers: Record<string, string> = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: { code?: number; message?: string; error_user_msg?: string };
    } & T;

    if (!res.ok) {
      const code = String(json?.error?.code ?? res.status);
      const message =
        json?.error?.error_user_msg ||
        json?.error?.message ||
        `Meta Cloud API returned HTTP ${res.status}`;
      const isRateLimited = res.status === 429 || code === '130429' || code === '80007' || code === '4';
      const isTokenExpired = code === '190' || res.status === 401;
      return {
        ok: false,
        status: res.status,
        errorCode: code,
        errorMessage: message,
        isRateLimited,
        isTokenExpired,
      };
    }

    return { ok: true, status: res.status, data: json as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      errorCode: 'NETWORK_ERROR',
      errorMessage: err instanceof Error ? err.message : 'Unable to reach Meta WhatsApp Cloud API.',
    };
  }
}

export async function exchangeEmbeddedSignupCode(code: string): Promise<
  MetaApiResult<{ access_token: string; expires_in?: number }>
> {
  const appId = (process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  if (!appId || !appSecret) {
    return {
      ok: false,
      status: 503,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'META_APP_ID and META_APP_SECRET must be configured on the server.',
    };
  }
  const qs = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    code,
  });
  return metaFetch<{ access_token: string; expires_in?: number }>(`/oauth/access_token?${qs.toString()}`);
}

/**
 * Fallback discovery when Meta Embedded Signup postMessage omits waba_id / phone_number_id.
 * Uses /debug_token granular_scopes (app token) to find authorized WABA IDs, then lists phone numbers.
 */
export async function discoverAuthorizedWabaAndPhone(
  userAccessToken: string,
  knownWabaId?: string,
): Promise<{ wabaId: string; phoneNumberId: string }> {
  let wabaId = (knownWabaId || '').trim();
  const appId = (process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();

  if (!wabaId && appId && appSecret) {
    const appToken = `${appId}|${appSecret}`;
    const qs = new URLSearchParams({
      input_token: userAccessToken,
      access_token: appToken,
    });
    const debugRes = await metaFetch<{
      data?: {
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
    }>(`/debug_token?${qs.toString()}`);

    const scopes = debugRes.data?.data?.granular_scopes || [];
    for (const s of scopes) {
      if (
        (s.scope === 'whatsapp_business_messaging' || s.scope === 'whatsapp_business_management') &&
        Array.isArray(s.target_ids) &&
        s.target_ids.length > 0
      ) {
        wabaId = String(s.target_ids[0]);
        break;
      }
    }
  }

  let phoneNumberId = '';
  if (wabaId) {
    const phoneList = await metaFetch<{
      data?: Array<{ id: string; display_phone_number?: string }>;
    }>(`/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number`, {
      accessToken: userAccessToken,
    });
    if (phoneList.ok && phoneList.data?.data?.length) {
      phoneNumberId = String(phoneList.data.data[0].id);
    }
  }

  return { wabaId, phoneNumberId };
}

/**
 * Subscribes the Meta App to the authorized WhatsApp Business Account so delivery,
 * read receipts, and STOP opt-out webhooks start arriving immediately.
 */
export async function subscribeWabaToApp(
  wabaId: string,
  accessToken: string,
): Promise<MetaApiResult<{ success?: boolean }>> {
  if (!wabaId || !accessToken) {
    return { ok: false, status: 400, errorMessage: 'Missing WABA ID or access token.' };
  }
  return metaFetch<{ success?: boolean }>(`/${encodeURIComponent(wabaId)}/subscribed_apps`, {
    method: 'POST',
    accessToken,
  });
}

export async function fetchPhoneNumberDetails(
  phoneNumberId: string,
  accessToken: string,
): Promise<
  MetaApiResult<{
    id: string;
    display_phone_number?: string;
    verified_name?: string;
    quality_rating?: string;
    code_verification_status?: string;
  }>
> {
  const fields = 'id,display_phone_number,verified_name,quality_rating,code_verification_status';
  return metaFetch(`/${encodeURIComponent(phoneNumberId)}?fields=${fields}`, { accessToken });
}

export async function sendMetaTemplateMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  recipientE164: string;
  templateName: string;
  language?: string;
  parameterValues: string[];
}): Promise<MetaApiResult<{ messages?: Array<{ id: string }> }>> {
  const to = toMetaRecipientDigits(params.recipientE164);
  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: params.templateName,
      language: { code: params.language || 'en' },
      components:
        params.parameterValues.length > 0
          ? [
              {
                type: 'body',
                parameters: params.parameterValues.map((value) => ({
                  type: 'text',
                  text: value || '—',
                })),
              },
            ]
          : [],
    },
  };
  return metaFetch(`/${encodeURIComponent(params.phoneNumberId)}/messages`, {
    method: 'POST',
    accessToken: params.accessToken,
    body,
  });
}

export async function sendMetaTextMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  recipientE164: string;
  text: string;
}): Promise<MetaApiResult<{ messages?: Array<{ id: string }> }>> {
  const to = toMetaRecipientDigits(params.recipientE164);
  return metaFetch(`/${encodeURIComponent(params.phoneNumberId)}/messages`, {
    method: 'POST',
    accessToken: params.accessToken,
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: false, body: params.text },
    },
  });
}

export async function submitMetaMessageTemplate(params: {
  wabaId: string;
  accessToken: string;
  name: string;
  category: 'UTILITY' | 'MARKETING';
  language: string;
  metaBody: string;
  exampleValues: string[];
}): Promise<MetaApiResult<{ id?: string; status?: string; category?: string }>> {
  const bodyComponent: Record<string, unknown> = {
    type: 'BODY',
    text: params.metaBody,
  };
  if (params.exampleValues.length > 0) {
    bodyComponent.example = { body_text: [params.exampleValues] };
  }
  return metaFetch(`/${encodeURIComponent(params.wabaId)}/message_templates`, {
    method: 'POST',
    accessToken: params.accessToken,
    body: {
      name: params.name,
      category: params.category,
      language: params.language,
      components: [bodyComponent],
    },
  });
}

export async function fetchMetaTemplateStatus(params: {
  wabaId: string;
  accessToken: string;
  templateName: string;
}): Promise<
  MetaApiResult<{
    data?: Array<{ id: string; name: string; status: string; rejected_reason?: string }>;
  }>
> {
  const qs = new URLSearchParams({
    name: params.templateName,
    fields: 'id,name,status,rejected_reason',
  });
  return metaFetch(`/${encodeURIComponent(params.wabaId)}/message_templates?${qs.toString()}`, {
    accessToken: params.accessToken,
  });
}
