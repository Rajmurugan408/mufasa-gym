import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDedupeKey,
  buildMetaTemplatePayload,
  buildWhatsAppManualLink,
  canSendWelcomeMessage,
  DEFAULT_WELCOME_TEMPLATE_BODY,
  evaluateWhatsAppSetupSteps,
  getSendableTemplateBody,
  isOptInKeyword,
  isOptOutKeyword,
  matchesReminderOffset,
  mergeMessageStatus,
  normalizeWhatsAppE164,
  recheckScheduledMessageEligibility,
  renderWhatsAppTemplate,
  selectReminderKind,
  verifyMetaWebhookSignature,
} from './whatsappLogic.ts';

test('normalizeWhatsAppE164 handles Indian default and international numbers', () => {
  assert.equal(normalizeWhatsAppE164('9876543210', '+91'), '+919876543210');
  assert.equal(normalizeWhatsAppE164('+91 98765-43210', '+91'), '+919876543210');
  assert.equal(normalizeWhatsAppE164('09876543210', '+91'), '+919876543210');
  assert.equal(normalizeWhatsAppE164('+1 415 555 2671', '+91'), '+14155552671');
  assert.equal(normalizeWhatsAppE164('+971501234567', '+971'), '+971501234567');
  assert.equal(normalizeWhatsAppE164('12345', '+91'), null);
  assert.equal(normalizeWhatsAppE164('5123456789', '+91'), null);
});

test('renderWhatsAppTemplate and buildMetaTemplatePayload map placeholders consistently', () => {
  const rendered = renderWhatsAppTemplate(DEFAULT_WELCOME_TEMPLATE_BODY, {
    customer_name: 'Karthik',
    member_id: 'MFG-000010',
    joining_date: '01 Jan 2027',
    membership_plan: '3 Months',
    expiry_date: '01 Apr 2027',
    membership_fees: '4,000',
    amount_paid: '2,500',
    balance_amount: '1,500',
    gym_contact_number: '+91 98765 43210',
  });
  assert.match(rendered, /Hello Karthik,/);
  assert.match(rendered, /Member ID: MFG-000010/);
  assert.match(rendered, /Balance: ₹1,500/);

  const payload = buildMetaTemplatePayload('Hello {{customer_name}}, ID {{member_id}} ({{customer_name}})', {
    customer_name: 'Karthik',
    member_id: 'MFG-000010',
  });
  assert.equal(payload.metaBody, 'Hello {{1}}, ID {{2}} ({{1}})');
  assert.deepEqual(payload.parameterKeys, ['customer_name', 'member_id']);
  assert.deepEqual(payload.parameterValues, ['Karthik', 'MFG-000010']);
});

test('canSendWelcomeMessage enforces approval, consent, opt-out, and dedupe', () => {
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Pending Approval',
      consent: { consentStatus: true, optedOut: false },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: false,
    }).allowed,
    false,
  );
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Rejected',
      consent: { consentStatus: true, optedOut: false },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: false,
    }).allowed,
    false,
  );
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Approved',
      consent: { consentStatus: false, optedOut: false },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: false,
    }).allowed,
    false,
  );
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Approved',
      consent: { consentStatus: true, optedOut: true },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: false,
    }).allowed,
    false,
  );
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Approved',
      consent: { consentStatus: true, optedOut: false },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: true,
    }).allowed,
    false,
  );
  assert.equal(
    canSendWelcomeMessage({
      registrationStatus: 'Approved',
      consent: { consentStatus: true, optedOut: false },
      automationEnabled: true,
      welcomeEnabled: true,
      alreadySentOrQueued: false,
    }).allowed,
    true,
  );
});

test('selectReminderKind uses renewal wording when balance is zero', () => {
  assert.equal(selectReminderKind(1500), 'fees_reminder');
  assert.equal(selectReminderKind(0), 'renewal_reminder');
});

test('recheckScheduledMessageEligibility cancels on full payment, renewal, archive, or opt-out', () => {
  assert.equal(
    recheckScheduledMessageEligibility({
      messageType: 'fees_reminder',
      automationPaused: false,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      isArchived: false,
      consentStatus: true,
      optedOut: false,
      currentBalance: 0,
    }).allowed,
    false,
  );
  assert.equal(
    recheckScheduledMessageEligibility({
      messageType: 'renewal_reminder',
      automationPaused: false,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      isArchived: false,
      consentStatus: true,
      optedOut: false,
      currentBalance: 0,
      expectedMembershipId: 'ms-1',
      currentMembershipId: 'ms-2',
    }).allowed,
    false,
  );
  assert.equal(
    recheckScheduledMessageEligibility({
      messageType: 'fees_reminder',
      automationPaused: false,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      isArchived: true,
      consentStatus: true,
      optedOut: false,
      currentBalance: 1000,
    }).allowed,
    false,
  );
  assert.equal(
    recheckScheduledMessageEligibility({
      messageType: 'fees_reminder',
      automationPaused: true,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      isArchived: false,
      consentStatus: true,
      optedOut: false,
      currentBalance: 1000,
    }).allowed,
    false,
  );
});

test('matchesReminderOffset matches before, on, and after due dates', () => {
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-03', -7), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-07', -3), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-09', -1), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-10', 0), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-11', 1), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-13', 3), true);
  assert.equal(matchesReminderOffset('2027-01-10', '2027-01-08', -3), false);
});

test('mergeMessageStatus prevents read status from regressing to delivered', () => {
  assert.equal(mergeMessageStatus('sent', 'delivered'), 'delivered');
  assert.equal(mergeMessageStatus('delivered', 'read'), 'read');
  assert.equal(mergeMessageStatus('read', 'delivered'), 'read');
  assert.equal(mergeMessageStatus('cancelled', 'sent'), 'cancelled');
  assert.equal(mergeMessageStatus('read', 'failed'), 'read');
});

test('getSendableTemplateBody keeps approved version live while edited draft awaits approval', () => {
  const result = getSendableTemplateBody({
    body: 'New draft {{customer_name}}',
    approvedBody: 'Approved live {{customer_name}}',
    approvalStatus: 'Pending Approval',
  });
  assert.equal(result.body, 'Approved live {{customer_name}}');
  assert.equal(result.isUsingFallbackApproved, true);
});

test('verifyMetaWebhookSignature validates HMAC-SHA256 strictly', () => {
  const body = JSON.stringify({ object: 'whatsapp_business_account' });
  const secret = 'test-secret-123';
  const sig = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
  assert.equal(verifyMetaWebhookSignature(body, sig, secret), true);
  assert.equal(verifyMetaWebhookSignature(body, sig, 'wrong-secret'), false);
  assert.equal(verifyMetaWebhookSignature(body, 'sha256=deadbeef', secret), false);
  assert.equal(verifyMetaWebhookSignature(body, undefined, secret), false);
});

test('dedupe keys and opt-out keyword detection work as expected', () => {
  assert.equal(buildDedupeKey('welcome', { memberId: 'm1' }), 'welcome:m1');
  assert.equal(
    buildDedupeKey('fees_reminder', { memberId: 'm1', membershipId: 'ms1', dueDate: '2027-01-10', offsetDays: -3 }),
    'fees_reminder:m1:ms1:2027-01-10:-3',
  );
  assert.equal(isOptOutKeyword('STOP'), true);
  assert.equal(isOptOutKeyword('  unsubscribe '), true);
  assert.equal(isOptOutKeyword('hello'), false);
  assert.equal(isOptInKeyword('START'), true);
});

test('buildWhatsAppManualLink builds safe official wa.me links and rejects invalid phones', () => {
  const link = buildWhatsAppManualLink('9876543210', 'Hello Raj! Balance ₹1,500', '+91');
  assert.ok(link);
  assert.ok(link.startsWith('https://wa.me/919876543210?text='));
  assert.ok(link.includes(encodeURIComponent('Hello Raj!')));
  assert.equal(buildWhatsAppManualLink('123', 'Hello', '+91'), null);
  assert.equal(buildWhatsAppManualLink('5123456789', 'Hello', '+91'), null);
});

test('evaluateWhatsAppSetupSteps only requires app-level secrets before Embedded Signup', () => {
  const steps = evaluateWhatsAppSetupSteps({
    metaAppIdConfigured: true,
    metaAppSecretConfigured: true,
    metaEmbeddedSignupConfigIdConfigured: true,
    webhookVerifyTokenConfigured: true,
    webhookUrlHint: 'https://example.com/api/webhooks/whatsapp',
    connectionStatus: 'not_connected',
    credentialSource: 'none',
    hasPhoneNumberId: false,
  });
  assert.equal(steps.length, 7);
  const envStep = steps.find((s) => s.id === 'env_secrets');
  const webhookStep = steps.find((s) => s.id === 'webhook');
  const connectStep = steps.find((s) => s.id === 'test_connection');
  assert.equal(envStep?.status, 'completed');
  assert.equal(webhookStep?.status, 'completed');
  assert.equal(connectStep?.status, 'pending');
});
