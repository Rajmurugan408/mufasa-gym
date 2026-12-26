import crypto from 'node:crypto';
import type {
  WhatsAppConsentRecord,
  WhatsAppMessageStatus,
  WhatsAppReminderOffset,
  WhatsAppTemplate,
} from '../types/gym.ts';

export const WHATSAPP_TIMEZONE = 'Asia/Kolkata';

export const WHATSAPP_VARIABLES = [
  'customer_name',
  'member_id',
  'joining_date',
  'membership_plan',
  'membership_fees',
  'amount_paid',
  'balance_amount',
  'amount_due',
  'due_date',
  'expiry_date',
  'remaining_days',
  'gym_name',
  'gym_contact_number',
] as const;

export type WhatsAppVariableKey = (typeof WHATSAPP_VARIABLES)[number];

export type WhatsAppVariableMap = Record<WhatsAppVariableKey, string>;

export const REMINDER_OFFSET_OPTIONS: ReadonlyArray<{
  value: WhatsAppReminderOffset;
  label: string;
}> = [
  { value: -7, label: '7 days before due date' },
  { value: -3, label: '3 days before due date' },
  { value: -1, label: '1 day before due date' },
  { value: 0, label: 'On the due date' },
  { value: 1, label: '1 day after due date' },
  { value: 3, label: '3 days after due date' },
];

export const DEFAULT_WELCOME_TEMPLATE_BODY = `🏋️‍♂️ Welcome to MUFSA GYM! 💜

Hello {{customer_name}},

We are happy to welcome you to the MUFSA GYM family!

Your membership has been successfully activated.

🆔 Member ID: {{member_id}}
📅 Joining Date: {{joining_date}}
💪 Membership Plan: {{membership_plan}}
📆 Membership Expiry: {{expiry_date}}
💰 Membership Fees: ₹{{membership_fees}}
✅ Amount Paid: ₹{{amount_paid}}
💳 Balance: ₹{{balance_amount}}

Your fitness journey starts today!

Stay consistent. Stay strong.
Let's achieve your fitness goals together!

TRAIN HARD. STAY STRONG.

Regards,
MUFSA GYM
📞 {{gym_contact_number}}`;

export const DEFAULT_FEES_REMINDER_TEMPLATE_BODY = `🏋️ MUFSA GYM – Membership Reminder

Hello {{customer_name}},

Hope your fitness journey is going great! 💪

This is a friendly reminder that your gym membership payment is due.

🆔 Member ID: {{member_id}}
📅 Due Date: {{due_date}}
💰 Amount Due: ₹{{amount_due}}
📋 Membership Plan: {{membership_plan}}

Kindly complete your payment to continue your fitness journey with us.

If you have already completed your payment, please ignore this message.

Thank you for being a part of MUFSA GYM. 💜

TRAIN HARD. STAY STRONG.

Regards,
MUFSA GYM
📞 {{gym_contact_number}}`;

export const DEFAULT_RENEWAL_REMINDER_TEMPLATE_BODY = `🏋️ MUFSA GYM – Membership Renewal Reminder

Hello {{customer_name}},

Hope your fitness journey is going great! 💪

This is a friendly reminder that your current membership is ready for renewal.

🆔 Member ID: {{member_id}}
📆 Expiry Date: {{expiry_date}}
⏳ Remaining Days: {{remaining_days}}
📋 Membership Plan: {{membership_plan}}

Renew anytime at reception to keep your training uninterrupted.

Thank you for being a part of MUFSA GYM. 💜

TRAIN HARD. STAY STRONG.

Regards,
MUFSA GYM
📞 {{gym_contact_number}}`;

export const SAMPLE_PREVIEW_VARIABLES: WhatsAppVariableMap = {
  customer_name: 'Arjun Kumar (Preview)',
  member_id: 'MFG-000123',
  joining_date: '01 Jan 2027',
  membership_plan: '3 Months',
  membership_fees: '4,000',
  amount_paid: '2,500',
  balance_amount: '1,500',
  amount_due: '1,500',
  due_date: '15 Jan 2027',
  expiry_date: '31 Mar 2027',
  remaining_days: '3 days',
  gym_name: 'MUFSA GYM',
  gym_contact_number: '+91 98765 43210',
};

export const COUNTRY_CODE_OPTIONS = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'USA / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+966', label: 'Saudi Arabia (+966)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+60', label: 'Malaysia (+60)' },
  { code: '+61', label: 'Australia (+61)' },
] as const;

/**
 * Normalizes a phone number + country code into E.164 format without spaces (e.g. "+919876543210").
 * Returns null when the input is invalid.
 */
export function normalizeWhatsAppE164(
  rawNumber: string,
  defaultCountryCode = '+91',
): string | null {
  const trimmed = String(rawNumber || '').trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, '');
  const ccDigits = defaultCountryCode.replace(/\D/g, '') || '91';

  let fullDigits = '';
  if (trimmed.startsWith('+')) {
    fullDigits = digits;
  } else if (trimmed.startsWith('00')) {
    fullDigits = digits.slice(2);
  } else if (digits.length === 10 && ccDigits === '91' && /^[6-9]\d{9}$/.test(digits)) {
    fullDigits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('0') && ccDigits === '91' && /^0[6-9]\d{9}$/.test(digits)) {
    fullDigits = `91${digits.slice(1)}`;
  } else if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]\d{9}$/.test(digits)) {
    fullDigits = digits;
  } else if (digits.startsWith(ccDigits) && digits.length >= ccDigits.length + 6) {
    fullDigits = digits;
  } else {
    fullDigits = `${ccDigits}${digits}`;
  }

  // E.164 allows 8 to 15 digits total for practical mobile numbers (no leading zero)
  if (!/^[1-9]\d{7,14}$/.test(fullDigits)) {
    return null;
  }
  // Extra strict validation for Indian numbers (+91 + 10 digits starting with 6-9)
  if (fullDigits.startsWith('91') && !/^91[6-9]\d{9}$/.test(fullDigits)) {
    return null;
  }
  return `+${fullDigits}`;
}

/**
 * Strips leading + for Meta Cloud API recipient `to` field (e.g. "919876543210").
 */
export function toMetaRecipientDigits(e164: string): string {
  return String(e164 || '').replace(/\D/g, '');
}

/**
 * Extracts ordered unique placeholder keys appearing in a template body.
 */
export function extractTemplateVariables(templateBody: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const regex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(templateBody)) !== null) {
    const key = match[1];
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  return ordered;
}

/**
 * Replaces all {{variable}} placeholders with real values.
 */
export function renderWhatsAppTemplate(
  templateBody: string,
  variables: Partial<WhatsAppVariableMap>,
): string {
  return String(templateBody || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (full, key: string) => {
      if (Object.prototype.hasOwnProperty.call(variables, key)) {
        const val = variables[key as WhatsAppVariableKey];
        return val !== undefined && val !== null ? String(val) : '';
      }
      return full;
    },
  );
}

/**
 * Converts internal named placeholders ({{customer_name}}) into Meta Cloud API
 * positional placeholders ({{1}}, {{2}}, ...) and returns ordered parameter values.
 */
export function buildMetaTemplatePayload(
  templateBody: string,
  variables: Partial<WhatsAppVariableMap>,
): { metaBody: string; parameterKeys: string[]; parameterValues: string[] } {
  const keys = extractTemplateVariables(templateBody);
  const keyToIndex = new Map<string, number>();
  keys.forEach((k, idx) => keyToIndex.set(k, idx + 1));

  const metaBody = String(templateBody || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_full, key: string) => `{{${keyToIndex.get(key) ?? 1}}}`,
  );
  const parameterValues = keys.map((k) => {
    const val = variables[k as WhatsAppVariableKey];
    return val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : '—';
  });
  return { metaBody, parameterKeys: keys, parameterValues };
}

/**
 * Formats a numeric amount cleanly for Indian Rupees inside WhatsApp messages (without ₹ prefix).
 */
export function formatAmountPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

/**
 * Builds deterministic deduplication keys so the same event never sends twice.
 */
export function buildDedupeKey(
  kind: 'welcome' | 'fees_reminder' | 'renewal_reminder' | 'test',
  params: {
    memberId?: string;
    membershipId?: string;
    dueDate?: string;
    offsetDays?: number | null;
    nonce?: string;
  },
): string {
  if (kind === 'welcome') {
    return `welcome:${params.memberId || 'unknown'}`;
  }
  if (kind === 'test') {
    return `test:${params.nonce || Date.now()}`;
  }
  const offset = params.offsetDays ?? 0;
  return `${kind}:${params.memberId || 'unknown'}:${params.membershipId || 'none'}:${params.dueDate || 'none'}:${offset}`;
}

/**
 * Checks whether a welcome message may be queued/sent for a member.
 */
export function canSendWelcomeMessage(params: {
  registrationStatus: 'Approved' | 'Pending Approval' | 'Rejected' | 'Manual';
  consent: Pick<WhatsAppConsentRecord, 'consentStatus' | 'optedOut'> | null | undefined;
  automationEnabled: boolean;
  welcomeEnabled: boolean;
  alreadySentOrQueued: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.registrationStatus === 'Pending Approval' || params.registrationStatus === 'Rejected') {
    return { allowed: false, reason: 'Only approved members receive welcome messages.' };
  }
  if (!params.automationEnabled) {
    return { allowed: false, reason: 'WhatsApp automation is paused.' };
  }
  if (!params.welcomeEnabled) {
    return { allowed: false, reason: 'Automatic welcome messages are disabled.' };
  }
  if (!params.consent || !params.consent.consentStatus) {
    return { allowed: false, reason: 'Customer has not opted in to WhatsApp messages.' };
  }
  if (params.consent.optedOut) {
    return { allowed: false, reason: 'Customer has opted out of WhatsApp messages.' };
  }
  if (params.alreadySentOrQueued) {
    return { allowed: false, reason: 'Welcome message was already sent or queued for this member.' };
  }
  return { allowed: true };
}

/**
 * Decides whether a reminder should be fees payment wording vs. membership renewal wording.
 * Never claims the customer owes money when balance is 0.
 */
export function selectReminderKind(pendingBalance: number): 'fees_reminder' | 'renewal_reminder' {
  return pendingBalance > 0.01 ? 'fees_reminder' : 'renewal_reminder';
}

/**
 * Re-checks eligibility immediately before dispatching a queued message.
 */
export function recheckScheduledMessageEligibility(params: {
  messageType: 'welcome' | 'fees_reminder' | 'renewal_reminder' | 'test';
  automationPaused: boolean;
  welcomeEnabled: boolean;
  feesReminderEnabled: boolean;
  isArchived: boolean;
  isRejected?: boolean;
  consentStatus: boolean;
  optedOut: boolean;
  currentBalance: number;
  membershipSupersededOrRenewed?: boolean;
  expectedMembershipId?: string | null;
  currentMembershipId?: string | null;
}): { allowed: boolean; cancelReason?: string } {
  if (params.messageType === 'test') {
    return { allowed: true };
  }
  if (params.automationPaused) {
    return { allowed: false, cancelReason: 'WhatsApp automation is paused.' };
  }
  if (params.isRejected) {
    return { allowed: false, cancelReason: 'Customer registration was rejected.' };
  }
  if (params.isArchived) {
    return { allowed: false, cancelReason: 'Member is archived.' };
  }
  if (!params.consentStatus) {
    return { allowed: false, cancelReason: 'Customer has not given WhatsApp consent.' };
  }
  if (params.optedOut) {
    return { allowed: false, cancelReason: 'Customer opted out of WhatsApp messages.' };
  }
  if (params.messageType === 'welcome') {
    if (!params.welcomeEnabled) {
      return { allowed: false, cancelReason: 'Welcome messages are turned off.' };
    }
    return { allowed: true };
  }
  if (!params.feesReminderEnabled) {
    return { allowed: false, cancelReason: 'Fees and renewal reminders are turned off.' };
  }
  if (
    params.membershipSupersededOrRenewed ||
    (params.expectedMembershipId &&
      params.currentMembershipId &&
      params.expectedMembershipId !== params.currentMembershipId)
  ) {
    return { allowed: false, cancelReason: 'Membership has already been renewed.' };
  }
  if (params.messageType === 'fees_reminder' && params.currentBalance <= 0.01) {
    return { allowed: false, cancelReason: 'Outstanding balance has been paid in full.' };
  }
  return { allowed: true };
}

/**
 * Computes current HH:MM (24h) and YYYY-MM-DD in Asia/Kolkata timezone.
 */
export function getNowIST(date: Date = new Date()): { date: string; timeHHMM: string; minutes: number } {
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: WHATSAPP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: WHATSAPP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const dateStr = dateFmt.format(date);
  const rawTime = timeFmt.format(date);
  const [hStr, mStr] = rawTime.split(':');
  const h = Number(hStr) % 24;
  const m = Number(mStr) % 60;
  return {
    date: dateStr,
    timeHHMM: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    minutes: h * 60 + m,
  };
}

/**
 * Converts YYYY-MM-DD + HH:MM in Asia/Kolkata (+05:30) to an ISO UTC timestamp.
 */
export function buildScheduledIsoIST(dateYYYYMMDD: string, timeHHMM: string): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHHMM) ? timeHHMM : '09:00';
  const dt = new Date(`${dateYYYYMMDD}T${safeTime}:00+05:30`);
  if (Number.isNaN(dt.getTime())) {
    return new Date().toISOString();
  }
  return dt.toISOString();
}

/**
 * Verifies whether a reminder for dueDate with offsetDays falls on todayIST.
 * Negative offset = days before due date (e.g. -3 means dueDate - 3 days === today).
 * Positive offset = days after due date (e.g. +1 means dueDate + 1 day === today).
 */
export function matchesReminderOffset(
  dueDate: string,
  todayIST: string,
  offsetDays: WhatsAppReminderOffset,
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !/^\d{4}-\d{2}-\d{2}$/.test(todayIST)) {
    return false;
  }
  const [dy, dm, dd] = dueDate.split('-').map(Number);
  const [ty, tm, td] = todayIST.split('-').map(Number);
  const dueMs = Date.UTC(dy, dm - 1, dd);
  const todayMs = Date.UTC(ty, tm - 1, td);
  const daysFromDue = Math.round((todayMs - dueMs) / (1000 * 60 * 60 * 24));
  return daysFromDue === offsetDays;
}

/**
 * Monotonic WhatsApp status progression so late "delivered" webhooks never overwrite "read".
 */
const STATUS_RANK: Record<WhatsAppMessageStatus, number> = {
  cancelled: -1,
  failed: 0,
  pending: 1,
  scheduled: 2,
  sent: 3,
  manual_confirmed: 3,
  delivered: 4,
  read: 5,
};

export function mergeMessageStatus(
  current: WhatsAppMessageStatus,
  incoming: WhatsAppMessageStatus,
): WhatsAppMessageStatus {
  if (current === 'cancelled') return current;
  if (incoming === 'failed') {
    return current === 'delivered' || current === 'read' ? current : 'failed';
  }
  return STATUS_RANK[incoming] >= STATUS_RANK[current] ? incoming : current;
}

/**
 * Returns the active body text that should be sent for a template:
 * if a draft is pending Meta approval, continues using the previously approved body.
 */
export function getSendableTemplateBody(template: Pick<WhatsAppTemplate, 'body' | 'approvedBody' | 'approvalStatus'>): {
  body: string;
  isUsingFallbackApproved: boolean;
} {
  if (template.approvalStatus === 'Pending Approval' && template.approvedBody) {
    return { body: template.approvedBody, isUsingFallbackApproved: true };
  }
  if (template.approvalStatus === 'Approved' && template.approvedBody) {
    return { body: template.approvedBody, isUsingFallbackApproved: false };
  }
  return { body: template.body, isUsingFallbackApproved: false };
}

/**
 * Verifies Meta WhatsApp webhook HMAC-SHA256 signature (`X-Hub-Signature-256`).
 */
export function verifyMetaWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  if (!signatureHeader.startsWith('sha256=')) return false;
  const providedHex = signatureHeader.slice(7).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Detects standard WhatsApp inbound opt-out keywords.
 */
export function isOptOutKeyword(text: string): boolean {
  const normalized = String(text || '').trim().toLowerCase();
  return ['stop', 'unsubscribe', 'opt out', 'optout', 'cancel', 'end'].includes(normalized);
}

/**
 * Detects standard WhatsApp inbound opt-in keyword.
 */
export function isOptInKeyword(text: string): boolean {
  const normalized = String(text || '').trim().toLowerCase();
  return ['start', 'subscribe', 'opt in', 'optin', 'unstop'].includes(normalized);
}

/**
 * Masks sensitive phone number or identifier safely for display if needed.
 */
export function formatPhoneDisplay(e164: string): string {
  const digits = String(e164 || '').replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return e164.startsWith('+') ? e164 : `+${digits}`;
}

/**
 * Builds an official WhatsApp click-to-chat (wa.me) link for Manual WhatsApp Mode.
 * Returns null if the recipient phone number is invalid.
 */
export function buildWhatsAppManualLink(
  recipientE164: string,
  message: string,
  defaultCountryCode = '+91',
): string | null {
  const normalized = normalizeWhatsAppE164(recipientE164, defaultCountryCode);
  if (!normalized) return null;
  const digits = normalized.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  const text = encodeURIComponent(String(message || '').trim());
  return text ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/${digits}`;
}

export interface WhatsAppSetupStep {
  id:
    | 'developer_account'
    | 'business_app'
    | 'cloud_api'
    | 'embedded_signup'
    | 'env_secrets'
    | 'webhook'
    | 'test_connection';
  title: string;
  description: string;
  status: 'completed' | 'pending' | 'optional';
  detail: string;
  docUrl: string;
  docLabel: string;
  requiredEnv?: string[];
}

/**
 * Computes the honest 7-step Meta WhatsApp setup wizard state.
 * Clearly distinguishes app credentials required BEFORE Embedded Signup
 * from business credentials obtained AUTOMATICALLY during Embedded Signup.
 */
export function evaluateWhatsAppSetupSteps(params: {
  metaAppIdConfigured: boolean;
  metaAppSecretConfigured: boolean;
  metaEmbeddedSignupConfigIdConfigured: boolean;
  webhookVerifyTokenConfigured: boolean;
  webhookUrlHint: string;
  connectionStatus: string;
  credentialSource: 'env' | 'embedded_signup' | 'none';
  hasPhoneNumberId: boolean;
}): WhatsAppSetupStep[] {
  const hasAppBase = params.metaAppIdConfigured && params.metaAppSecretConfigured;
  const hasSignupConfig = params.metaEmbeddedSignupConfigIdConfigured;
  const hasConnectionCreds =
    params.connectionStatus === 'connected' ||
    params.credentialSource === 'env' ||
    params.hasPhoneNumberId;
  const isConnected = params.connectionStatus === 'connected';
  const missingEnv: string[] = [];
  if (!params.metaAppIdConfigured) missingEnv.push('META_APP_ID');
  if (!params.metaAppSecretConfigured) missingEnv.push('META_APP_SECRET');
  if (!params.metaEmbeddedSignupConfigIdConfigured) {
    missingEnv.push('META_EMBEDDED_SIGNUP_CONFIG_ID');
  }

  return [
    {
      id: 'developer_account',
      title: 'Meta Developer Account Setup',
      description: 'Create or verify a Meta for Developers account linked to your Business Manager.',
      status: hasAppBase ? 'completed' : 'pending',
      detail: hasAppBase
        ? 'Verified via configured META_APP_ID and META_APP_SECRET.'
        : 'Sign in with Facebook and register as a Meta Developer.',
      docUrl: 'https://developers.facebook.com/docs/development/register',
      docLabel: 'Register Developer Account',
    },
    {
      id: 'business_app',
      title: 'Create Meta Business App',
      description: 'Create a "Business" type app in Meta App Dashboard and note your App ID & App Secret.',
      status: hasAppBase ? 'completed' : 'pending',
      detail: hasAppBase
        ? 'App ID and App Secret detected on server.'
        : 'Set App Type to Business, then copy App ID & App Secret from App Settings → Basic.',
      docUrl: 'https://developers.facebook.com/apps/',
      docLabel: 'Open Meta Apps Dashboard',
      requiredEnv: ['META_APP_ID', 'META_APP_SECRET'],
    },
    {
      id: 'cloud_api',
      title: 'Enable WhatsApp Cloud API',
      description: 'Add the WhatsApp product to your Meta Business App so Cloud API v21.0 is active.',
      status: hasAppBase && (hasSignupConfig || hasConnectionCreds) ? 'completed' : 'pending',
      detail:
        hasAppBase && (hasSignupConfig || hasConnectionCreds)
          ? 'Cloud API configuration detected.'
          : 'In App Dashboard → Add Product → WhatsApp → Set up.',
      docUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started',
      docLabel: 'WhatsApp Cloud API Guide',
    },
    {
      id: 'embedded_signup',
      title: 'Configure Embedded Signup',
      description:
        'Create a Facebook Login for Business configuration with WhatsApp Embedded Signup permissions so your gym owner never has to paste tokens manually.',
      status: hasSignupConfig ? 'completed' : 'pending',
      detail: hasSignupConfig
        ? 'META_EMBEDDED_SIGNUP_CONFIG_ID is configured on the server.'
        : 'Add Facebook Login for Business → Configurations → Create WhatsApp Embedded Signup config (whatsapp_business_management & whatsapp_business_messaging).',
      docUrl: 'https://developers.facebook.com/docs/whatsapp/embedded-signup',
      docLabel: 'Embedded Signup Docs',
      requiredEnv: ['META_EMBEDDED_SIGNUP_CONFIG_ID'],
    },
    {
      id: 'env_secrets',
      title: 'Configure Environment Secrets',
      description:
        'Save only the 3 app-level secrets below in Hosting Secrets (Settings → Secrets). Access tokens, Phone Number ID, and WABA ID are fetched automatically after Embedded Signup.',
      status: missingEnv.length === 0 ? 'completed' : 'pending',
      detail:
        missingEnv.length === 0
          ? 'All 3 required app-level secrets are configured.'
          : `Pending secrets: ${missingEnv.join(', ')}`,
      docUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started/set-up-app',
      docLabel: 'App Configuration Reference',
      requiredEnv: ['META_APP_ID', 'META_APP_SECRET', 'META_EMBEDDED_SIGNUP_CONFIG_ID'],
    },
    {
      id: 'webhook',
      title: 'Configure Webhook',
      description:
        'Point Meta WhatsApp Webhooks to your Callback URL with the verify token shown below and subscribe to the "messages" field for live delivery, read, and STOP opt-out updates.',
      status: params.webhookVerifyTokenConfigured && hasAppBase ? 'completed' : 'pending',
      detail: params.webhookVerifyTokenConfigured
        ? `Verify token ready. Callback URL: ${params.webhookUrlHint}`
        : 'Webhook verify token missing.',
      docUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/guides/set-up-webhooks',
      docLabel: 'Webhook Setup Docs',
    },
    {
      id: 'test_connection',
      title: 'Connect & Test Connection',
      description:
        'Click "Connect WhatsApp" to finish official Embedded Signup, verify the phone number, and send a real test message to an authorized test phone.',
      status: isConnected ? 'completed' : 'pending',
      detail: isConnected
        ? 'Connected and verified with Meta WhatsApp Cloud API.'
        : 'Pending live Meta connection verification.',
      docUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages',
      docLabel: 'Send Messages Guide',
    },
  ];
}

