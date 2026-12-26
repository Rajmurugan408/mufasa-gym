import crypto from 'node:crypto';
import type {
  Member,
  Membership,
  WhatsAppConsentRecord,
  WhatsAppManualRecipient,
  WhatsAppMessageLog,
  WhatsAppMessageQueueItem,
  WhatsAppOverviewPayload,
  WhatsAppReminderOffset,
  WhatsAppTemplate,
} from '../types/gym.ts';
import { addDays, formatDateIST, getTodayIST } from '../lib/gymLogic.ts';
import {
  buildDedupeKey,
  buildMetaTemplatePayload,
  buildScheduledIsoIST,
  buildWhatsAppManualLink,
  canSendWelcomeMessage,
  formatAmountPlain,
  getNowIST,
  getSendableTemplateBody,
  isOptInKeyword,
  isOptOutKeyword,
  matchesReminderOffset,
  mergeMessageStatus,
  normalizeWhatsAppE164,
  recheckScheduledMessageEligibility,
  renderWhatsAppTemplate,
  selectReminderKind,
  type WhatsAppVariableMap,
} from '../lib/whatsappLogic.ts';
import { buildMemberDirectoryRows, type DatabaseState, recordAudit } from './store.ts';
import {
  fetchPhoneNumberDetails,
  getWhatsAppPublicEnvStatus,
  resolveMetaCredentials,
  sendMetaTemplateMessage,
} from './whatsappApi.ts';

function buildVariablesForMember(
  state: DatabaseState,
  member: Member,
  membership: Membership | null,
  amountPaid: number,
  pendingBalance: number,
  remainingDays: number | null,
): WhatsAppVariableMap {
  const gymName = state.settings.gymName || 'MUFSA GYM';
  const contact = state.whatsappSettings.ownerContactNumber || state.settings.contactNumber || '';
  const dueDate = membership?.expiryDate || '';

  return {
    customer_name: member.fullName,
    member_id: member.memberCode,
    joining_date: formatDateIST(member.joiningDate),
    membership_plan: membership?.planName || '—',
    membership_fees: formatAmountPlain(membership?.finalAmount || 0),
    amount_paid: formatAmountPlain(amountPaid),
    balance_amount: formatAmountPlain(pendingBalance),
    amount_due: formatAmountPlain(pendingBalance),
    due_date: formatDateIST(dueDate),
    expiry_date: formatDateIST(dueDate),
    remaining_days:
      remainingDays === null
        ? '—'
        : remainingDays < 0
          ? `${Math.abs(remainingDays)} days overdue`
          : remainingDays === 0
            ? 'Today'
            : `${remainingDays} days`,
    gym_name: gymName,
    gym_contact_number: contact,
  };
}

export function upsertConsentRecord(
  state: DatabaseState,
  params: {
    memberId?: string | null;
    registrationId?: string | null;
    fullName: string;
    whatsappNumberE164: string;
    countryCode: string;
    consentStatus: boolean;
    source: 'registration' | 'admin' | 'webhook';
    optedOut?: boolean;
    optOutReason?: string;
  },
): WhatsAppConsentRecord {
  const now = new Date().toISOString();
  const existing = state.whatsappConsents.find(
    (c) =>
      c.whatsappNumberE164 === params.whatsappNumberE164 ||
      (params.memberId && c.memberId === params.memberId),
  );

  if (existing) {
    existing.whatsappNumberE164 = params.whatsappNumberE164;
    existing.countryCode = params.countryCode || existing.countryCode || '+91';
    if (params.memberId) existing.memberId = params.memberId;
    if (params.registrationId) existing.registrationId = params.registrationId;
    if (params.fullName) existing.fullName = params.fullName;
    existing.consentStatus = params.consentStatus;
    if (params.consentStatus && !existing.consentAt) existing.consentAt = now;
    if (params.optedOut !== undefined) {
      existing.optedOut = params.optedOut;
      existing.optedOutAt = params.optedOut ? now : null;
      existing.optOutReason = params.optedOut ? params.optOutReason || 'Withdrawn' : '';
    }
    existing.source = params.source;
    existing.updatedAt = now;
    return existing;
  }

  const record: WhatsAppConsentRecord = {
    id: crypto.randomUUID(),
    memberId: params.memberId ?? null,
    registrationId: params.registrationId ?? null,
    fullName: params.fullName,
    whatsappNumberE164: params.whatsappNumberE164,
    countryCode: params.countryCode || '+91',
    consentStatus: params.consentStatus,
    consentAt: params.consentStatus ? now : null,
    optedOut: Boolean(params.optedOut),
    optedOutAt: params.optedOut ? now : null,
    optOutReason: params.optedOut ? params.optOutReason || 'Withdrawn' : '',
    source: params.source,
    updatedAt: now,
  };
  state.whatsappConsents.unshift(record);
  return record;
}

export function getMemberConsent(
  state: DatabaseState,
  member: Pick<Member, 'id' | 'whatsappNumberE164' | 'whatsappNumber' | 'whatsappCountryCode' | 'whatsappOptIn' | 'whatsappOptedOut'>,
): { e164: string | null; consentStatus: boolean; optedOut: boolean } {
  const e164 =
    member.whatsappNumberE164 ||
    normalizeWhatsAppE164(member.whatsappNumber, member.whatsappCountryCode || '+91');
  const rec = state.whatsappConsents.find(
    (c) => c.memberId === member.id || (e164 && c.whatsappNumberE164 === e164),
  );
  if (rec) {
    return { e164: rec.whatsappNumberE164, consentStatus: rec.consentStatus, optedOut: rec.optedOut };
  }
  return {
    e164,
    consentStatus: Boolean(member.whatsappOptIn),
    optedOut: Boolean(member.whatsappOptedOut),
  };
}

function getTemplateByCategory(
  state: DatabaseState,
  category: 'welcome' | 'fees_reminder' | 'renewal_reminder',
): WhatsAppTemplate | undefined {
  return state.whatsappTemplates.find((t) => t.category === category);
}

/**
 * Syncs environment credentials into connection status on read (without ever returning secrets).
 */
export function syncEnvConnectionStatus(state: DatabaseState) {
  const envStatus = getWhatsAppPublicEnvStatus(state.whatsappWebhookVerifyToken, false);
  if (
    envStatus.cloudApiReady &&
    state.whatsappConnection.status === 'not_connected' &&
    state.whatsappConnection.credentialSource !== 'embedded_signup'
  ) {
    state.whatsappConnection.phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    state.whatsappConnection.wabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
    state.whatsappConnection.credentialSource = 'env';
    state.whatsappConnection.status = 'pending_verification';
    state.whatsappConnection.updatedAt = new Date().toISOString();
  }
}

/**
 * Queues a welcome message when a member is approved & activated.
 * Never queues for pending/rejected registrations, opted-out customers, or duplicates.
 */
export function queueWelcomeMessageIfEligible(
  state: DatabaseState,
  params: {
    member: Member;
    membership: Membership;
    amountPaid: number;
    pendingBalance: number;
    registrationStatus: 'Approved' | 'Manual';
  },
): { queued: boolean; reason?: string; queueItem?: WhatsAppMessageQueueItem } {
  const consentInfo = getMemberConsent(state, params.member);
  const dedupeKey = buildDedupeKey('welcome', { memberId: params.member.id });
  const alreadySentOrQueued =
    state.whatsappQueue.some((q) => q.dedupeKey === dedupeKey && q.status !== 'cancelled') ||
    state.whatsappLogs.some(
      (l) => l.dedupeKey === dedupeKey && ['sent', 'delivered', 'read', 'pending', 'scheduled'].includes(l.deliveryStatus),
    );

  const check = canSendWelcomeMessage({
    registrationStatus: params.registrationStatus,
    consent: { consentStatus: consentInfo.consentStatus, optedOut: consentInfo.optedOut },
    automationEnabled: state.whatsappSettings.automationEnabled,
    welcomeEnabled: state.whatsappSettings.welcomeEnabled,
    alreadySentOrQueued,
  });

  if (!check.allowed) {
    return { queued: false, reason: check.reason };
  }

  const template = getTemplateByCategory(state, 'welcome');
  if (!template || !template.enabled) {
    return { queued: false, reason: 'Welcome message template is disabled.' };
  }

  if (!consentInfo.e164) {
    return { queued: false, reason: 'Member WhatsApp number is missing or invalid.' };
  }

  const { body: activeBody } = getSendableTemplateBody(template);
  const vars = buildVariablesForMember(
    state,
    params.member,
    params.membership,
    params.amountPaid,
    params.pendingBalance,
    null,
  );
  const rendered = renderWhatsAppTemplate(activeBody, vars);
  const metaPayload = buildMetaTemplatePayload(activeBody, vars);
  const now = new Date().toISOString();

  const item: WhatsAppMessageQueueItem = {
    id: crypto.randomUUID(),
    dedupeKey,
    messageType: 'welcome',
    memberId: params.member.id,
    memberCode: params.member.memberCode,
    customerName: params.member.fullName,
    membershipId: params.membership.id,
    recipientE164: consentInfo.e164,
    templateId: template.id,
    templateName: template.metaTemplateName,
    renderedBody: rendered,
    metaParameterValues: metaPayload.parameterValues,
    dueDate: getTodayIST(),
    offsetDays: 0,
    scheduledFor: now,
    status: 'pending',
    attempts: 0,
    maxAttempts: 3,
    nextAttemptAt: null,
    lastError: '',
    logId: null,
    createdAt: now,
    updatedAt: now,
  };

  state.whatsappQueue.unshift(item);
  return { queued: true, queueItem: item };
}

/**
 * Cancels pending/scheduled payment reminders for a membership once paid in full.
 */
export function cancelPendingPaymentReminders(
  state: DatabaseState,
  memberId: string,
  membershipId: string,
  reason = 'Outstanding balance paid in full.',
): number {
  const now = new Date().toISOString();
  let count = 0;
  for (const q of state.whatsappQueue) {
    if (
      q.memberId === memberId &&
      q.membershipId === membershipId &&
      q.messageType === 'fees_reminder' &&
      (q.status === 'pending' || q.status === 'scheduled')
    ) {
      q.status = 'cancelled';
      q.lastError = reason;
      q.updatedAt = now;
      count += 1;
    }
  }
  return count;
}

/**
 * Cancels pending/scheduled renewal reminders when a membership is renewed or archived.
 */
export function cancelPendingMembershipReminders(
  state: DatabaseState,
  memberId: string,
  reason: string,
  onlyMembershipId?: string,
): number {
  const now = new Date().toISOString();
  let count = 0;
  for (const q of state.whatsappQueue) {
    if (
      q.memberId === memberId &&
      (q.messageType === 'fees_reminder' || q.messageType === 'renewal_reminder') &&
      (!onlyMembershipId || q.membershipId === onlyMembershipId) &&
      (q.status === 'pending' || q.status === 'scheduled')
    ) {
      q.status = 'cancelled';
      q.lastError = reason;
      q.updatedAt = now;
      count += 1;
    }
  }
  return count;
}

/**
 * Scans active non-archived members for due fees or renewal reminders matching
 * configured reminder offsets in Asia/Kolkata timezone and enqueues them idempotently.
 */
export function enqueueDueReminders(state: DatabaseState, nowDate: Date = new Date()): number {
  if (!state.whatsappSettings.automationEnabled || !state.whatsappSettings.feesReminderEnabled) {
    return 0;
  }

  const ist = getNowIST(nowDate);
  const offsets = state.whatsappSettings.reminderOffsets || [0];
  const rows = buildMemberDirectoryRows(state).filter((m) => !m.isArchived && m.currentMembership);
  let queued = 0;

  for (const row of rows) {
    const ms = row.currentMembership!;
    if (!ms.expiryDate) continue;

    const consentInfo = getMemberConsent(state, row);
    if (!consentInfo.consentStatus || consentInfo.optedOut || !consentInfo.e164) continue;

    const kind = selectReminderKind(row.pendingBalance);
    const template = getTemplateByCategory(state, kind);
    if (!template || !template.enabled) continue;

    for (const offset of offsets) {
      if (!matchesReminderOffset(ms.expiryDate, ist.date, offset)) continue;

      const dedupeKey = buildDedupeKey(kind, {
        memberId: row.id,
        membershipId: ms.id,
        dueDate: ms.expiryDate,
        offsetDays: offset,
      });

      const exists =
        state.whatsappQueue.some((q) => q.dedupeKey === dedupeKey) ||
        state.whatsappLogs.some((l) => l.dedupeKey === dedupeKey);
      if (exists) continue;

      const { body: activeBody } = getSendableTemplateBody(template);
      const vars = buildVariablesForMember(
        state,
        row,
        ms,
        row.amountPaid,
        row.pendingBalance,
        row.remainingDays,
      );
      const rendered = renderWhatsAppTemplate(activeBody, vars);
      const metaPayload = buildMetaTemplatePayload(activeBody, vars);
      const scheduledFor = buildScheduledIsoIST(ist.date, state.whatsappSettings.sendTimeHHMM);
      const nowIso = nowDate.toISOString();

      state.whatsappQueue.unshift({
        id: crypto.randomUUID(),
        dedupeKey,
        messageType: kind,
        memberId: row.id,
        memberCode: row.memberCode,
        customerName: row.fullName,
        membershipId: ms.id,
        recipientE164: consentInfo.e164,
        templateId: template.id,
        templateName: template.metaTemplateName,
        renderedBody: rendered,
        metaParameterValues: metaPayload.parameterValues,
        dueDate: ms.expiryDate,
        offsetDays: offset,
        scheduledFor,
        status: 'scheduled',
        attempts: 0,
        maxAttempts: 3,
        nextAttemptAt: null,
        lastError: '',
        logId: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      queued += 1;
    }
  }

  return queued;
}

/**
 * Processes due WhatsApp queue items via the real Meta Cloud API.
 * Strictly re-checks balance, renewal, archive, consent, opt-out, and template approval status.
 * NEVER fabricates sent/delivered/read statuses when credentials are missing or API fails.
 */
export async function processWhatsAppQueue(
  state: DatabaseState,
  options: { onlyQueueIds?: string[] } = {},
): Promise<{
  sent: number;
  failed: number;
  cancelled: number;
  skippedReason?: string;
}> {
  const now = new Date();
  const nowIso = now.toISOString();
  const creds = resolveMetaCredentials(
    state.whatsappConnection.phoneNumberId,
    state.whatsappConnection.wabaId,
    state.whatsappSecret,
  );

  // When owner selects Manual WhatsApp Mode and no explicit single item is requested, skip automatic Cloud API dispatch.
  if (!options.onlyQueueIds && state.whatsappSettings.messagingMode === 'manual') {
    return {
      sent: 0,
      failed: 0,
      cancelled: 0,
      skippedReason: 'Manual WhatsApp Mode is active. Switch to Automatic Cloud API Mode for scheduled sending.',
    };
  }

  // First enqueue any due reminders for today IST if running scheduled pass
  if (!options.onlyQueueIds) {
    enqueueDueReminders(state, now);
  }

  const rowsByMemberId = new Map(buildMemberDirectoryRows(state).map((r) => [r.id, r]));
  const dueItems = state.whatsappQueue.filter((q) => {
    if (options.onlyQueueIds && !options.onlyQueueIds.includes(q.id)) return false;
    if (q.status !== 'pending' && q.status !== 'scheduled') return false;
    if (q.scheduledFor > nowIso && !options.onlyQueueIds) return false;
    if (q.nextAttemptAt && q.nextAttemptAt > nowIso && !options.onlyQueueIds) return false;
    return true;
  });

  if (dueItems.length === 0) {
    return { sent: 0, failed: 0, cancelled: 0 };
  }

  let sent = 0;
  let failed = 0;
  let cancelled = 0;

  for (const item of dueItems) {
    // 1. Live eligibility re-check
    if (item.messageType !== 'test' && item.memberId) {
      const row = rowsByMemberId.get(item.memberId);
      if (!row) {
        item.status = 'cancelled';
        item.lastError = 'Member record no longer exists.';
        item.updatedAt = nowIso;
        cancelled += 1;
        continue;
      }
      const consent = getMemberConsent(state, row);
      const check = recheckScheduledMessageEligibility({
        messageType: item.messageType,
        automationPaused: !state.whatsappSettings.automationEnabled,
        welcomeEnabled: state.whatsappSettings.welcomeEnabled,
        feesReminderEnabled: state.whatsappSettings.feesReminderEnabled,
        isArchived: row.isArchived,
        consentStatus: consent.consentStatus,
        optedOut: consent.optedOut,
        currentBalance: row.pendingBalance,
        expectedMembershipId: item.membershipId,
        currentMembershipId: row.currentMembership?.id ?? null,
      });
      if (!check.allowed) {
        item.status = 'cancelled';
        item.lastError = check.cancelReason || 'Cancelled by pre-send eligibility check.';
        item.updatedAt = nowIso;
        cancelled += 1;
        continue;
      }
    }

    // 2. Enforce real credentials — NEVER simulate delivery
    if (!creds) {
      item.status = 'failed';
      item.attempts += 1;
      item.lastError =
        'Meta WhatsApp Business Cloud API is not connected or missing WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID.';
      item.updatedAt = nowIso;
      recordLogEntry(state, item, {
        deliveryStatus: 'failed',
        failureReason: item.lastError,
        metaErrorCode: 'NOT_CONFIGURED',
        failedAt: nowIso,
      });
      failed += 1;
      continue;
    }

    // 3. Enforce Meta template approval before business-initiated send
    const tpl = state.whatsappTemplates.find((t) => t.id === item.templateId);
    if (item.messageType !== 'test' && tpl && tpl.approvalStatus !== 'Approved' && !tpl.approvedBody) {
      item.status = 'failed';
      item.attempts += 1;
      item.lastError = `Template "${tpl.name}" is ${tpl.approvalStatus}. Submit and get Meta approval before sending business-initiated messages.`;
      item.updatedAt = nowIso;
      recordLogEntry(state, item, {
        deliveryStatus: 'failed',
        failureReason: item.lastError,
        metaErrorCode: 'TEMPLATE_NOT_APPROVED',
        failedAt: nowIso,
      });
      failed += 1;
      continue;
    }

    // 4. Send real Meta Cloud API template message
    const apiRes = await sendMetaTemplateMessage({
      phoneNumberId: creds.phoneNumberId,
      accessToken: creds.accessToken,
      recipientE164: item.recipientE164,
      templateName: item.templateName || 'hello_world',
      language: tpl?.language || 'en',
      parameterValues: item.metaParameterValues || [],
    });

    item.attempts += 1;
    item.updatedAt = new Date().toISOString();

    if (apiRes.ok && apiRes.data?.messages?.[0]?.id) {
      const wamid = String(apiRes.data.messages[0].id);
      item.status = 'sent';
      item.lastError = '';
      item.nextAttemptAt = null;
      recordLogEntry(state, item, {
        wamid,
        deliveryStatus: 'sent',
        sentAt: item.updatedAt,
      });
      sent += 1;
    } else {
      const errMsg = apiRes.errorMessage || 'Meta Cloud API rejected message.';
      const errCode = apiRes.errorCode || String(apiRes.status);

      if (apiRes.isTokenExpired) {
        state.whatsappConnection.status = 'token_expired';
        state.whatsappConnection.lastError = errMsg;
        state.whatsappConnection.updatedAt = item.updatedAt;
      }

      const canRetry = !apiRes.isTokenExpired && item.attempts < item.maxAttempts;
      const backoffMs = apiRes.isRateLimited ? 15 * 60_000 : 5 * 60_000;
      item.status = canRetry ? 'pending' : 'failed';
      item.lastError = errMsg;
      item.nextAttemptAt = canRetry ? new Date(Date.now() + backoffMs).toISOString() : null;

      recordLogEntry(state, item, {
        deliveryStatus: 'failed',
        failureReason: errMsg,
        metaErrorCode: errCode,
        failedAt: item.updatedAt,
      });
      failed += 1;
    }
  }

  return {
    sent,
    failed,
    cancelled,
    skippedReason: !creds ? 'WhatsApp Cloud API credentials are not configured yet.' : undefined,
  };
}

function recordLogEntry(
  state: DatabaseState,
  item: WhatsAppMessageQueueItem,
  patch: {
    wamid?: string;
    deliveryStatus: WhatsAppMessageLog['deliveryStatus'];
    sentAt?: string | null;
    deliveredAt?: string | null;
    readAt?: string | null;
    failedAt?: string | null;
    failureReason?: string;
    metaErrorCode?: string;
  },
): WhatsAppMessageLog {
  const existing = state.whatsappLogs.find((l) => l.queueId === item.id);
  const now = new Date().toISOString();

  if (existing) {
    if (patch.wamid) existing.wamid = patch.wamid;
    existing.deliveryStatus = mergeMessageStatus(existing.deliveryStatus, patch.deliveryStatus);
    if (patch.sentAt) existing.sentAt = patch.sentAt;
    if (patch.deliveredAt) existing.deliveredAt = patch.deliveredAt;
    if (patch.readAt) {
      existing.readAt = patch.readAt;
      existing.readStatus = 'Read';
    }
    if (patch.failedAt) existing.failedAt = patch.failedAt;
    if (patch.failureReason !== undefined) existing.failureReason = patch.failureReason;
    if (patch.metaErrorCode !== undefined) existing.metaErrorCode = patch.metaErrorCode;
    existing.attempts = item.attempts;
    existing.updatedAt = now;
    return existing;
  }

  const log: WhatsAppMessageLog = {
    id: crypto.randomUUID(),
    queueId: item.id,
    dedupeKey: item.dedupeKey,
    wamid: patch.wamid || '',
    messageType: item.messageType,
    memberId: item.memberId,
    memberCode: item.memberCode,
    customerName: item.customerName,
    membershipId: item.membershipId,
    recipientE164: item.recipientE164,
    templateName: item.templateName,
    messagePreview: item.renderedBody,
    scheduledDate: item.dueDate || item.scheduledFor.slice(0, 10),
    sentAt: patch.sentAt ?? null,
    deliveredAt: patch.deliveredAt ?? null,
    readAt: patch.readAt ?? null,
    failedAt: patch.failedAt ?? null,
    deliveryStatus: patch.deliveryStatus,
    readStatus: patch.readAt ? 'Read' : 'Not Read',
    failureReason: patch.failureReason || '',
    metaErrorCode: patch.metaErrorCode || '',
    attempts: item.attempts,
    createdAt: now,
    updatedAt: now,
  };
  state.whatsappLogs.unshift(log);
  item.logId = log.id;
  if (state.whatsappLogs.length > 1000) state.whatsappLogs.length = 1000;
  return log;
}

/**
 * Applies incoming Meta webhook payload (statuses + inbound STOP/START opt-out messages).
 */
export function processMetaWebhookPayload(
  state: DatabaseState,
  payload: Record<string, unknown>,
): { statusUpdates: number; consentUpdates: number } {
  let statusUpdates = 0;
  let consentUpdates = 0;
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray((entry as { changes?: unknown[] }).changes)
      ? (entry as { changes: Array<{ value?: Record<string, unknown> }> }).changes
      : [];
    for (const change of changes) {
      const value = change?.value || {};
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];

      for (const rawSt of statuses) {
        const st = rawSt as {
          id?: string;
          status?: string;
          timestamp?: string;
          errors?: Array<{ code?: number; message?: string; title?: string }>;
        };
        const wamid = String(st.id || '');
        const incoming = String(st.status || '').toLowerCase();
        if (!wamid || !['sent', 'delivered', 'read', 'failed'].includes(incoming)) continue;

        const log = state.whatsappLogs.find((l) => l.wamid === wamid);
        if (!log) continue;

        const ts = st.timestamp
          ? new Date(Number(st.timestamp) * 1000).toISOString()
          : new Date().toISOString();
        log.deliveryStatus = mergeMessageStatus(
          log.deliveryStatus,
          incoming as WhatsAppMessageLog['deliveryStatus'],
        );
        if (incoming === 'sent') log.sentAt = ts;
        if (incoming === 'delivered') log.deliveredAt = ts;
        if (incoming === 'read') {
          log.readAt = ts;
          log.readStatus = 'Read';
        }
        if (incoming === 'failed') {
          log.failedAt = ts;
          const err = Array.isArray(st.errors) ? st.errors[0] : null;
          log.failureReason = String(err?.message || err?.title || 'Delivery failed');
          log.metaErrorCode = String(err?.code || '');
        }
        log.updatedAt = new Date().toISOString();

        if (log.queueId) {
          const q = state.whatsappQueue.find((x) => x.id === log.queueId);
          if (q) {
            q.status = mergeMessageStatus(q.status, log.deliveryStatus);
            q.updatedAt = log.updatedAt;
          }
        }
        statusUpdates += 1;
      }

      // Inbound customer STOP / START keywords
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const rawMsg of messages) {
        const msg = rawMsg as { from?: string; text?: { body?: string } };
        const fromDigits = String(msg.from || '').replace(/\D/g, '');
        const text = String(msg.text?.body || '').trim();
        if (!fromDigits || !text) continue;
        const e164 = `+${fromDigits}`;
        const nowIso = new Date().toISOString();

        if (isOptOutKeyword(text)) {
          upsertConsentRecord(state, {
            fullName: '',
            whatsappNumberE164: e164,
            countryCode: '+91',
            consentStatus: false,
            optedOut: true,
            optOutReason: `Inbound WhatsApp keyword: ${text.toUpperCase()}`,
            source: 'webhook',
          });
          for (const m of state.members) {
            if (m.whatsappNumberE164 === e164) {
              m.whatsappOptedOut = true;
              m.whatsappOptedOutAt = nowIso;
              m.updatedAt = nowIso;
              cancelPendingMembershipReminders(state, m.id, 'Customer opted out via WhatsApp.');
            }
          }
          recordAudit(state, 'whatsapp-webhook', 'WHATSAPP_OPT_OUT', 'consent', e164, `Opted out via "${text}"`);
          consentUpdates += 1;
        } else if (isOptInKeyword(text)) {
          upsertConsentRecord(state, {
            fullName: '',
            whatsappNumberE164: e164,
            countryCode: '+91',
            consentStatus: true,
            optedOut: false,
            source: 'webhook',
          });
          for (const m of state.members) {
            if (m.whatsappNumberE164 === e164) {
              m.whatsappOptIn = true;
              m.whatsappOptedOut = false;
              m.whatsappOptedOutAt = null;
              m.updatedAt = nowIso;
            }
          }
          consentUpdates += 1;
        }
      }
    }
  }

  return { statusUpdates, consentUpdates };
}

/**
 * Checks real connection health against Meta Graph API without faking success.
 */
export async function refreshConnectionHealth(state: DatabaseState): Promise<{
  ok: boolean;
  error?: string;
}> {
  const creds = resolveMetaCredentials(
    state.whatsappConnection.phoneNumberId,
    state.whatsappConnection.wabaId,
    state.whatsappSecret,
  );
  const now = new Date().toISOString();

  if (!creds) {
    state.whatsappConnection.status = 'not_connected';
    state.whatsappConnection.lastHealthCheckAt = now;
    state.whatsappConnection.lastError =
      'No Meta WhatsApp Cloud API credentials configured yet.';
    state.whatsappConnection.updatedAt = now;
    return { ok: false, error: state.whatsappConnection.lastError };
  }

  const res = await fetchPhoneNumberDetails(creds.phoneNumberId, creds.accessToken);
  state.whatsappConnection.lastHealthCheckAt = now;
  state.whatsappConnection.updatedAt = now;
  state.whatsappConnection.phoneNumberId = creds.phoneNumberId;
  state.whatsappConnection.wabaId = creds.wabaId;
  state.whatsappConnection.credentialSource = creds.source;

  if (!res.ok || !res.data) {
    state.whatsappConnection.status = res.isTokenExpired ? 'token_expired' : 'error';
    state.whatsappConnection.lastError = res.errorMessage || 'Health check failed.';
    return { ok: false, error: state.whatsappConnection.lastError };
  }

  state.whatsappConnection.status = 'connected';
  state.whatsappConnection.businessName =
    res.data.verified_name || state.settings.gymName || 'MUFSA GYM';
  state.whatsappConnection.displayPhoneNumber = res.data.display_phone_number || '';
  state.whatsappConnection.qualityRating = res.data.quality_rating || '';
  state.whatsappConnection.verificationStatus =
    res.data.code_verification_status || 'VERIFIED';
  state.whatsappConnection.lastError = '';
  if (!state.whatsappConnection.connectedAt) {
    state.whatsappConnection.connectedAt = now;
  }
  return { ok: true };
}

/**
 * Builds the real database-backed WhatsApp Overview payload.
 */
export function buildWhatsAppOverview(state: DatabaseState): WhatsAppOverviewPayload {
  syncEnvConnectionStatus(state);
  const today = getTodayIST();
  const logs = state.whatsappLogs;
  const queue = state.whatsappQueue;

  const welcomeSent = logs.filter(
    (l) =>
      l.channel !== 'manual_wa_me' &&
      l.messageType === 'welcome' &&
      ['sent', 'delivered', 'read'].includes(l.deliveryStatus),
  ).length;
  const feesRemindersSent = logs.filter(
    (l) =>
      l.channel !== 'manual_wa_me' &&
      (l.messageType === 'fees_reminder' || l.messageType === 'renewal_reminder') &&
      ['sent', 'delivered', 'read'].includes(l.deliveryStatus),
  ).length;
  const delivered = logs.filter(
    (l) => l.channel !== 'manual_wa_me' && ['delivered', 'read'].includes(l.deliveryStatus),
  ).length;
  const read = logs.filter(
    (l) => l.channel !== 'manual_wa_me' && l.deliveryStatus === 'read',
  ).length;
  const failed = logs.filter((l) => l.deliveryStatus === 'failed').length;
  const manualConfirmed = logs.filter(
    (l) => l.deliveryStatus === 'manual_confirmed' || l.channel === 'manual_wa_me',
  ).length;
  const pending = queue.filter((q) => q.status === 'pending' || q.status === 'scheduled').length;
  const todaysScheduled = queue.filter(
    (q) =>
      (q.status === 'pending' || q.status === 'scheduled') &&
      (q.dueDate === today || q.scheduledFor.slice(0, 10) === today),
  ).length;

  // Compute upcoming fees/renewal reminders from live member records & configured offsets
  const rows = buildMemberDirectoryRows(state).filter((m) => !m.isArchived && m.currentMembership);
  const offsets: WhatsAppReminderOffset[] =
    state.whatsappSettings.reminderOffsets.length > 0
      ? state.whatsappSettings.reminderOffsets
      : [0];
  const upcomingRemindersPreview: WhatsAppOverviewPayload['upcomingRemindersPreview'] = [];

  for (const row of rows) {
    const ms = row.currentMembership!;
    if (!ms.expiryDate) continue;
    const consent = getMemberConsent(state, row);
    const kind = selectReminderKind(row.pendingBalance);
    for (const offset of offsets) {
      const scheduledDate = addDays(ms.expiryDate, offset);
      if (scheduledDate >= today && scheduledDate <= addDays(today, 30)) {
        upcomingRemindersPreview.push({
          memberId: row.id,
          memberCode: row.memberCode,
          customerName: row.fullName,
          whatsappNumberE164: consent.e164 || row.whatsappNumber,
          planName: row.planName,
          dueDate: ms.expiryDate,
          amountDue: row.pendingBalance,
          kind,
          offsetDays: offset,
          scheduledDate,
          optedIn: consent.consentStatus,
          optedOut: consent.optedOut,
        });
      }
    }
  }
  upcomingRemindersPreview.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const optedInMembers = state.members.filter((m) => {
    if (m.isArchived) return false;
    const c = getMemberConsent(state, m);
    return c.consentStatus && !c.optedOut;
  }).length;
  const optedOutMembers = state.members.filter((m) => {
    if (m.isArchived) return false;
    const c = getMemberConsent(state, m);
    return c.optedOut;
  }).length;

  return {
    connection: { ...state.whatsappConnection },
    envStatus: getWhatsAppPublicEnvStatus(state.whatsappWebhookVerifyToken, true),
    settings: { ...state.whatsappSettings },
    stats: {
      welcomeSent,
      feesRemindersSent,
      delivered,
      read,
      failed,
      pending,
      todaysScheduled,
      upcomingReminders: upcomingRemindersPreview.length,
      manualConfirmed,
      optedInMembers,
      optedOutMembers,
    },
    upcomingRemindersPreview: upcomingRemindersPreview.slice(0, 15),
    recentLogs: [...logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12),
  };
}

/**
 * Builds ready-to-send wa.me click-to-chat payloads for Manual WhatsApp Mode.
 * Works completely free without Meta API credentials.
 */
export function buildManualRecipients(state: DatabaseState): WhatsAppManualRecipient[] {
  const welcomeTpl = getTemplateByCategory(state, 'welcome');
  const feesTpl = getTemplateByCategory(state, 'fees_reminder');
  const renewalTpl = getTemplateByCategory(state, 'renewal_reminder');

  const rows = buildMemberDirectoryRows(state).filter((m) => !m.isArchived);

  return rows.map((row) => {
    const ms = row.currentMembership;
    const consent = getMemberConsent(state, row);
    const kind = selectReminderKind(row.pendingBalance);
    const remTpl = kind === 'fees_reminder' ? feesTpl : renewalTpl;

    const vars = buildVariablesForMember(
      state,
      row,
      ms,
      row.amountPaid,
      row.pendingBalance,
      row.remainingDays,
    );

    const welcomeBody = welcomeTpl
      ? renderWhatsAppTemplate(getSendableTemplateBody(welcomeTpl).body, vars)
      : '';
    const reminderBody = remTpl
      ? renderWhatsAppTemplate(getSendableTemplateBody(remTpl).body, vars)
      : '';

    const rawPhone = consent.e164 || row.whatsappNumber || row.mobileNumber || '';
    const cc = row.whatsappCountryCode || '+91';

    const lastWelcome = state.whatsappLogs.find(
      (l) =>
        l.memberId === row.id &&
        l.messageType === 'welcome' &&
        (l.channel === 'manual_wa_me' || l.deliveryStatus === 'manual_confirmed'),
    );
    const lastReminder = state.whatsappLogs.find(
      (l) =>
        l.memberId === row.id &&
        (l.messageType === 'fees_reminder' || l.messageType === 'renewal_reminder') &&
        (l.channel === 'manual_wa_me' || l.deliveryStatus === 'manual_confirmed'),
    );

    return {
      memberId: row.id,
      memberCode: row.memberCode,
      customerName: row.fullName,
      whatsappNumberE164: normalizeWhatsAppE164(rawPhone, cc) || rawPhone,
      planName: row.planName || '—',
      joiningDate: row.joiningDate,
      expiryDate: row.expiryDate,
      dueDate: ms?.expiryDate || row.expiryDate || '',
      totalFees: row.totalFees,
      amountPaid: row.amountPaid,
      pendingBalance: row.pendingBalance,
      remainingDays: row.remainingDays,
      membershipStatus: row.membershipStatus,
      reminderKind: kind,
      optedIn: consent.consentStatus,
      optedOut: consent.optedOut,
      welcomeMessage: welcomeBody,
      reminderMessage: reminderBody,
      welcomeWaLink: buildWhatsAppManualLink(rawPhone, welcomeBody, cc),
      reminderWaLink: buildWhatsAppManualLink(rawPhone, reminderBody, cc),
      lastWelcomeManualAt: lastWelcome?.sentAt || lastWelcome?.createdAt || null,
      lastReminderManualAt: lastReminder?.sentAt || lastReminder?.createdAt || null,
    };
  });
}

/**
 * Records an owner-confirmed Manual WhatsApp Mode send (distinct from Meta Cloud API receipts).
 */
export function logManualWhatsAppConfirmation(
  state: DatabaseState,
  params: {
    memberId: string;
    messageType: 'welcome' | 'fees_reminder' | 'renewal_reminder';
    messagePreview: string;
    adminEmail: string;
  },
): { ok: boolean; error?: string; log?: WhatsAppMessageLog } {
  const row = buildMemberDirectoryRows(state).find((m) => m.id === params.memberId && !m.isArchived);
  if (!row) {
    return { ok: false, error: 'Member not found.' };
  }
  const consent = getMemberConsent(state, row);
  const recipientE164 =
    consent.e164 ||
    normalizeWhatsAppE164(row.whatsappNumber || row.mobileNumber, row.whatsappCountryCode || '+91') ||
    row.whatsappNumber;
  const now = new Date().toISOString();

  const log: WhatsAppMessageLog = {
    id: crypto.randomUUID(),
    queueId: null,
    dedupeKey: `manual-wa-me:${params.messageType}:${row.id}:${Date.now()}`,
    wamid: '',
    channel: 'manual_wa_me',
    messageType: params.messageType,
    memberId: row.id,
    memberCode: row.memberCode,
    customerName: row.fullName,
    membershipId: row.currentMembership?.id ?? null,
    recipientE164,
    templateName: `Manual (${params.messageType.replace('_', ' ')})`,
    messagePreview: params.messagePreview,
    scheduledDate: getTodayIST(),
    sentAt: now,
    deliveredAt: null,
    readAt: null,
    failedAt: null,
    deliveryStatus: 'manual_confirmed',
    readStatus: 'Unavailable',
    failureReason: '',
    metaErrorCode: '',
    attempts: 1,
    createdAt: now,
    updatedAt: now,
  };
  state.whatsappLogs.unshift(log);
  if (state.whatsappLogs.length > 1000) state.whatsappLogs.length = 1000;
  recordAudit(
    state,
    params.adminEmail,
    'WHATSAPP_MANUAL_CONFIRMED',
    'member',
    row.id,
    `Owner confirmed manual WhatsApp ${params.messageType} sent to ${row.fullName} (${recipientE164})`,
  );
  return { ok: true, log };
}

/**
 * Helper to create a manual immediate reminder queue item from the dashboard.
 */
export function queueManualReminder(
  state: DatabaseState,
  memberId: string,
): { ok: boolean; error?: string; queueItem?: WhatsAppMessageQueueItem } {
  const row = buildMemberDirectoryRows(state).find((m) => m.id === memberId && !m.isArchived);
  if (!row || !row.currentMembership) {
    return { ok: false, error: 'Active member membership not found.' };
  }
  const consent = getMemberConsent(state, row);
  if (!consent.consentStatus) {
    return { ok: false, error: 'Customer has not opted in to WhatsApp messages.' };
  }
  if (consent.optedOut) {
    return { ok: false, error: 'Customer has opted out of WhatsApp messages.' };
  }
  if (!consent.e164) {
    return { ok: false, error: 'Customer WhatsApp number is missing or invalid.' };
  }

  const kind = selectReminderKind(row.pendingBalance);
  const template = getTemplateByCategory(state, kind);
  if (!template) {
    return { ok: false, error: 'Reminder template not found.' };
  }

  const { body: activeBody } = getSendableTemplateBody(template);
  const vars = buildVariablesForMember(
    state,
    row,
    row.currentMembership,
    row.amountPaid,
    row.pendingBalance,
    row.remainingDays,
  );
  const rendered = renderWhatsAppTemplate(activeBody, vars);
  const metaPayload = buildMetaTemplatePayload(activeBody, vars);
  const now = new Date().toISOString();

  const item: WhatsAppMessageQueueItem = {
    id: crypto.randomUUID(),
    dedupeKey: `manual:${kind}:${row.id}:${Date.now()}`,
    messageType: kind,
    memberId: row.id,
    memberCode: row.memberCode,
    customerName: row.fullName,
    membershipId: row.currentMembership.id,
    recipientE164: consent.e164,
    templateId: template.id,
    templateName: template.metaTemplateName,
    renderedBody: rendered,
    metaParameterValues: metaPayload.parameterValues,
    dueDate: row.currentMembership.expiryDate,
    offsetDays: 0,
    scheduledFor: now,
    status: 'pending',
    attempts: 0,
    maxAttempts: 3,
    nextAttemptAt: null,
    lastError: '',
    logId: null,
    createdAt: now,
    updatedAt: now,
  };
  state.whatsappQueue.unshift(item);
  return { ok: true, queueItem: item };
}
