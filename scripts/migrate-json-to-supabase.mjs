// Safe, non-destructive migration of local JSON store -> Supabase PostgreSQL.
// Usage: node scripts/migrate-json-to-supabase.mjs
// Requires: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment or .env
// Behavior: upserts rows by primary key. Never deletes or truncates tables.

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const env = { ...process.env };
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) {
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim().replace(/^"|"$/g, '');
      if (!env[k]) env[k] = v;
    }
  }
}

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(1);
}

const dataFile = path.resolve(process.cwd(), 'data', 'mufsa-gym-store.json');
if (!fs.existsSync(dataFile)) {
  console.error('No local JSON store found at', dataFile);
  process.exit(1);
}

const state = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const sb = createClient(url, key, { auth: { persistSession: false } });

async function upsert(table, rows, onConflict = 'id') {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const { error } = await sb.from(table).upsert(rows, { onConflict });
  if (error) {
    console.error(`Failed to upsert ${table}:`, error.message);
    throw error;
  }
  console.log(`Upserted ${rows.length} row(s) into ${table}`);
}

async function main() {
  await upsert('membership_plans', (state.membershipPlans || []).map((p) => ({
    id: p.id, name: p.name, duration_months: p.durationMonths, price: p.price,
    description: p.description || '', personal_training_included: Boolean(p.personalTrainingIncluded),
    is_active: p.isActive !== false, created_at: p.createdAt, updated_at: p.updatedAt,
  })));

  if (state.settings) {
    const s = state.settings;
    await upsert('gym_settings', [{
      id: s.id || 'default', gym_name: s.gymName, tagline: s.tagline, logo_url: s.logoUrl || '',
      address: s.address, contact_number: s.contactNumber, whatsapp_number: s.whatsappNumber,
      email: s.email || '', opening_time: s.openingTime, closing_time: s.closingTime,
      registration_terms: s.registrationTerms, privacy_policy: s.privacyPolicy,
      receipt_footer: s.receiptFooter, receipt_prefix: s.receiptPrefix || 'RCP',
      reminder_template: s.reminderTemplate, public_registration_url: s.publicRegistrationUrl || '',
      updated_at: s.updatedAt,
    }]);
  }

  await upsert('registrations', (state.registrations || []).map((r) => ({
    id: r.id, registration_code: r.registrationCode, full_name: r.fullName,
    date_of_birth: r.dateOfBirth, age: r.age, gender: r.gender, mobile_number: r.mobileNumber,
    whatsapp_number: r.whatsappNumber, whatsapp_country_code: r.whatsappCountryCode || '+91',
    whatsapp_number_e164: r.whatsappNumberE164 || null, whatsapp_opt_in: Boolean(r.whatsappOptIn),
    whatsapp_consent_at: r.whatsappConsentAt || null, whatsapp_opted_out: Boolean(r.whatsappOptedOut),
    whatsapp_opted_out_at: r.whatsappOptedOutAt || null, email: r.email || '',
    address: r.address, emergency_contact_name: r.emergencyContactName,
    emergency_contact_number: r.emergencyContactNumber, profile_photo_url: r.profilePhotoUrl || '',
    height_cm: r.heightCm, weight_kg: r.weightKg, bmi: r.bmi ?? null, fitness_goal: r.fitnessGoal,
    previous_gym_experience: Boolean(r.previousGymExperience), experience_duration: r.experienceDuration || '',
    personal_trainer_required: Boolean(r.personalTrainerRequired), preferred_workout_time: r.preferredWorkoutTime,
    medical_conditions: r.medicalConditions || '', previous_injuries: r.previousInjuries || '',
    preferred_joining_date: r.preferredJoiningDate, preferred_plan_id: r.preferredPlanId || null,
    preferred_plan_name: r.preferredPlanName || '', batch: r.batch, additional_notes: r.additionalNotes || '',
    privacy_consent: Boolean(r.privacyConsent), terms_accepted: Boolean(r.termsAccepted),
    status: r.status, rejection_reason: r.rejectionReason || '', approved_member_id: r.approvedMemberId || null,
    submitted_at: r.submittedAt, updated_at: r.updatedAt,
  })));

  await upsert('members', (state.members || []).map((m) => ({
    id: m.id, member_code: m.memberCode, registration_id: m.registrationId || null, full_name: m.fullName,
    date_of_birth: m.dateOfBirth, age: m.age, gender: m.gender, mobile_number: m.mobileNumber,
    whatsapp_number: m.whatsappNumber, whatsapp_country_code: m.whatsappCountryCode || '+91',
    whatsapp_number_e164: m.whatsappNumberE164 || null, whatsapp_opt_in: Boolean(m.whatsappOptIn),
    whatsapp_consent_at: m.whatsappConsentAt || null, whatsapp_opted_out: Boolean(m.whatsappOptedOut),
    whatsapp_opted_out_at: m.whatsappOptedOutAt || null, email: m.email || '', address: m.address,
    emergency_contact_name: m.emergencyContactName, emergency_contact_number: m.emergencyContactNumber,
    profile_photo_url: m.profilePhotoUrl || '', height_cm: m.heightCm, weight_kg: m.weightKg,
    bmi: m.bmi ?? null, fitness_goal: m.fitnessGoal,
    previous_gym_experience: Boolean(m.previousGymExperience), experience_duration: m.experienceDuration || '',
    personal_trainer_required: Boolean(m.personalTrainerRequired), preferred_workout_time: m.preferredWorkoutTime || '',
    medical_conditions: m.medicalConditions || '', previous_injuries: m.previousInjuries || '',
    assigned_trainer: m.assignedTrainer || '', joining_date: m.joiningDate, batch: m.batch,
    admin_notes: m.adminNotes || '', is_archived: Boolean(m.isArchived),
    created_at: m.createdAt, updated_at: m.updatedAt,
  })));

  await upsert('memberships', (state.memberships || []).map((ms) => ({
    id: ms.id, member_id: ms.memberId, plan_id: ms.planId || null, plan_name: ms.planName,
    duration_months: ms.durationMonths, start_date: ms.startDate, expiry_date: ms.expiryDate,
    base_price: ms.basePrice, discount: ms.discount, final_amount: ms.finalAmount,
    status: ms.status, created_at: ms.createdAt, updated_at: ms.updatedAt,
  })));

  await upsert('payments', (state.payments || []).map((p) => ({
    id: p.id, receipt_number: p.receiptNumber, member_id: p.memberId, membership_id: p.membershipId,
    amount: p.amount, payment_method: p.paymentMethod, transaction_ref: p.transactionRef || '',
    payment_date: p.paymentDate, notes: p.notes || '', idempotency_key: p.idempotencyKey,
    created_by: p.createdBy || 'system', created_at: p.createdAt,
  })));

  await upsert('attendance', (state.attendance || []).map((a) => ({
    id: a.id, member_id: a.memberId, attendance_date: a.date, check_in_time: a.checkInTime,
    check_out_time: a.checkOutTime, membership_status_at_check_in: a.membershipStatusAtCheckIn,
    created_at: a.createdAt,
  })));

  await upsert('fitness_progress', (state.fitnessProgress || []).map((fp) => ({
    id: fp.id, member_id: fp.memberId, recorded_date: fp.recordedDate, weight_kg: fp.weightKg,
    height_cm: fp.heightCm, bmi: fp.bmi ?? null, notes: fp.notes || '', created_at: fp.createdAt,
  })));

  await upsert('notifications', (state.notifications || []).map((n) => ({
    id: n.id, type: n.type, title: n.title, message: n.message,
    reference_id: n.referenceId || null, is_read: Boolean(n.isRead), created_at: n.createdAt,
  })));

  await upsert('audit_logs', (state.auditLogs || []).map((a) => ({
    id: a.id, actor_email: a.actorEmail, action: a.action, entity_type: a.entityType,
    entity_id: a.entityId, summary: a.summary, created_at: a.createdAt,
  })));

  if (state.whatsappConnection) {
    const c = state.whatsappConnection;
    const sec = state.whatsappSecret;
    await upsert('whatsapp_connections', [{
      id: c.id || 'default', status: c.status, business_name: c.businessName,
      display_phone_number: c.displayPhoneNumber || '', phone_number_id: c.phoneNumberId || '',
      waba_id: c.wabaId || '', verification_status: c.verificationStatus || 'NOT_VERIFIED',
      quality_rating: c.qualityRating || '', encrypted_access_token: sec?.encryptedAccessToken || '',
      token_iv: sec?.iv || '', token_auth_tag: sec?.authTag || '', token_expires_at: c.tokenExpiresAt || null,
      credential_source: c.credentialSource || 'none', last_health_check_at: c.lastHealthCheckAt || null,
      last_error: c.lastError || '', connected_at: c.connectedAt || null,
      disconnected_at: c.disconnectedAt || null, updated_at: c.updatedAt,
    }]);
  }

  if (state.whatsappSettings) {
    const w = state.whatsappSettings;
    await upsert('whatsapp_settings', [{
      id: w.id || 'default', automation_enabled: w.automationEnabled !== false,
      welcome_enabled: w.welcomeEnabled !== false, fees_reminder_enabled: w.feesReminderEnabled !== false,
      reminder_offsets: w.reminderOffsets || [0], send_time_hhmm: w.sendTimeHHMM || '09:00',
      timezone: w.timezone || 'Asia/Kolkata', owner_contact_number: w.ownerContactNumber || '',
      updated_at: w.updatedAt,
    }]);
  }

  await upsert('whatsapp_templates', (state.whatsappTemplates || []).map((t) => ({
    id: t.id, category: t.category, name: t.name, meta_template_name: t.metaTemplateName,
    language: t.language || 'en', body: t.body, approved_body: t.approvedBody || '',
    default_body: t.defaultBody, enabled: t.enabled !== false, approval_status: t.approvalStatus || 'Draft',
    meta_template_id: t.metaTemplateId || '', rejection_reason: t.rejectionReason || '',
    last_submitted_at: t.lastSubmittedAt || null, last_approved_at: t.lastApprovedAt || null,
    version: t.version || 1, updated_at: t.updatedAt,
  })));

  await upsert('whatsapp_consents', (state.whatsappConsents || []).map((c) => ({
    id: c.id, member_id: c.memberId || null, registration_id: c.registrationId || null,
    full_name: c.fullName || '', whatsapp_number_e164: c.whatsappNumberE164,
    country_code: c.countryCode || '+91', consent_status: Boolean(c.consentStatus),
    consent_at: c.consentAt || null, opted_out: Boolean(c.optedOut), opted_out_at: c.optedOutAt || null,
    opt_out_reason: c.optOutReason || '', source: c.source || 'registration', updated_at: c.updatedAt,
  })));

  await upsert('whatsapp_message_queue', (state.whatsappQueue || []).map((q) => ({
    id: q.id, dedupe_key: q.dedupeKey, message_type: q.messageType, member_id: q.memberId || null,
    member_code: q.memberCode || '', customer_name: q.customerName || '', membership_id: q.membershipId || null,
    recipient_e164: q.recipientE164, template_id: q.templateId || null, template_name: q.templateName || '',
    rendered_body: q.renderedBody, meta_parameter_values: q.metaParameterValues || [],
    due_date: q.dueDate || null, offset_days: q.offsetDays ?? null, scheduled_for: q.scheduledFor,
    status: q.status, attempts: q.attempts || 0, max_attempts: q.maxAttempts || 3,
    next_attempt_at: q.nextAttemptAt || null, last_error: q.lastError || '', log_id: q.logId || null,
    created_at: q.createdAt, updated_at: q.updatedAt,
  })));

  await upsert('whatsapp_message_logs', (state.whatsappLogs || []).map((l) => ({
    id: l.id, queue_id: l.queueId || null, dedupe_key: l.dedupeKey || '', wamid: l.wamid || '',
    channel: l.channel || 'cloud_api', message_type: l.messageType, member_id: l.memberId || null,
    member_code: l.memberCode || '', customer_name: l.customerName || '', membership_id: l.membershipId || null,
    recipient_e164: l.recipientE164, template_name: l.templateName || '', message_preview: l.messagePreview || '',
    scheduled_date: l.scheduledDate || null, sent_at: l.sentAt || null, delivered_at: l.deliveredAt || null,
    read_at: l.readAt || null, failed_at: l.failedAt || null, delivery_status: l.deliveryStatus,
    read_status: l.readStatus || 'Not Read', failure_reason: l.failureReason || '',
    meta_error_code: l.metaErrorCode || '', attempts: l.attempts || 0,
    created_at: l.createdAt, updated_at: l.updatedAt,
  })));

  console.log('Migration complete. No tables were deleted or reset.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
