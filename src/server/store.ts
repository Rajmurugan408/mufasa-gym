import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminProfile,
  AttendanceRecord,
  AuditLog,
  DashboardSummary,
  FitnessProgress,
  GymSettings,
  Member,
  MemberDetailPayload,
  MemberDirectoryRow,
  Membership,
  MembershipPlan,
  NotificationItem,
  Payment,
  Registration,
  StoredWhatsAppSecret,
  WhatsAppConnection,
  WhatsAppConsentRecord,
  WhatsAppMessageLog,
  WhatsAppMessageQueueItem,
  WhatsAppSettings,
  WhatsAppTemplate,
} from '../types/gym.ts';
import {
  addCalendarMonths,
  calculatePaymentBreakdown,
  computeMembershipState,
  diffDays,
  formatSequentialCode,
  getMonthKeyIST,
  getTodayIST,
  isBirthdayToday,
} from '../lib/gymLogic.ts';
import {
  DEFAULT_FEES_REMINDER_TEMPLATE_BODY,
  DEFAULT_RENEWAL_REMINDER_TEMPLATE_BODY,
  DEFAULT_WELCOME_TEMPLATE_BODY,
  normalizeWhatsAppE164,
} from '../lib/whatsappLogic.ts';

export interface StoredAdminCredential extends AdminProfile {
  passwordSalt: string;
  passwordHash: string;
}

export interface DatabaseState {
  version: number;
  counters: {
    regSeq: number;
    memberSeq: number;
    receiptSeq: number;
  };
  adminCredentials: StoredAdminCredential[];
  membershipPlans: MembershipPlan[];
  registrations: Registration[];
  members: Member[];
  memberships: Membership[];
  payments: Payment[];
  attendance: AttendanceRecord[];
  fitnessProgress: FitnessProgress[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  settings: GymSettings;
  whatsappConnection: WhatsAppConnection;
  whatsappSecret: StoredWhatsAppSecret | null;
  whatsappSettings: WhatsAppSettings;
  whatsappTemplates: WhatsAppTemplate[];
  whatsappConsents: WhatsAppConsentRecord[];
  whatsappQueue: WhatsAppMessageQueueItem[];
  whatsappLogs: WhatsAppMessageLog[];
  whatsappWebhookVerifyToken?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'mufsa-gym-store.json');

export function createDefaultWhatsAppTemplates(now = new Date().toISOString()): WhatsAppTemplate[] {
  return [
    {
      id: '00000000-0000-4000-8000-000000000001',
      category: 'welcome',
      name: 'Welcome Message',
      metaTemplateName: 'mufsa_welcome_member',
      language: 'en',
      body: DEFAULT_WELCOME_TEMPLATE_BODY,
      approvedBody: '',
      defaultBody: DEFAULT_WELCOME_TEMPLATE_BODY,
      enabled: true,
      approvalStatus: 'Draft',
      metaTemplateId: '',
      rejectionReason: '',
      lastSubmittedAt: null,
      lastApprovedAt: null,
      version: 1,
      updatedAt: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      category: 'fees_reminder',
      name: 'Fees Payment Reminder',
      metaTemplateName: 'mufsa_fees_reminder',
      language: 'en',
      body: DEFAULT_FEES_REMINDER_TEMPLATE_BODY,
      approvedBody: '',
      defaultBody: DEFAULT_FEES_REMINDER_TEMPLATE_BODY,
      enabled: true,
      approvalStatus: 'Draft',
      metaTemplateId: '',
      rejectionReason: '',
      lastSubmittedAt: null,
      lastApprovedAt: null,
      version: 1,
      updatedAt: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000003',
      category: 'renewal_reminder',
      name: 'Membership Renewal Reminder',
      metaTemplateName: 'mufsa_renewal_reminder',
      language: 'en',
      body: DEFAULT_RENEWAL_REMINDER_TEMPLATE_BODY,
      approvedBody: '',
      defaultBody: DEFAULT_RENEWAL_REMINDER_TEMPLATE_BODY,
      enabled: true,
      approvalStatus: 'Draft',
      metaTemplateId: '',
      rejectionReason: '',
      lastSubmittedAt: null,
      lastApprovedAt: null,
      version: 1,
      updatedAt: now,
    },
  ];
}

function createInitialState(): DatabaseState {
  const now = new Date().toISOString();
  const appUrl =
    process.env.VITE_PUBLIC_SITE_URL && !process.env.VITE_PUBLIC_SITE_URL.includes('MY_PUBLIC_SITE_URL')
      ? process.env.VITE_PUBLIC_SITE_URL.replace(/\/$/, '')
      : process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
        ? process.env.APP_URL.replace(/\/$/, '')
        : '';

  return {
    version: 2,
    counters: {
      regSeq: 0,
      memberSeq: 0,
      receiptSeq: 0,
    },
    adminCredentials: [],
    membershipPlans: [
      {
        id: crypto.randomUUID(),
        name: '1 Month',
        durationMonths: 1,
        price: 1500,
        description: 'Full access to strength, free weights, and cardio floors.',
        personalTrainingIncluded: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: '3 Months',
        durationMonths: 3,
        price: 4000,
        description: 'Quarterly training pass with an initial fitness assessment.',
        personalTrainingIncluded: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: '6 Months',
        durationMonths: 6,
        price: 7200,
        description: 'Half-year plan with body composition tracking and guidance.',
        personalTrainingIncluded: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: crypto.randomUUID(),
        name: '12 Months',
        durationMonths: 12,
        price: 12500,
        description: 'Best-value annual membership with quarterly progress reviews.',
        personalTrainingIncluded: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    registrations: [],
    members: [],
    memberships: [],
    payments: [],
    attendance: [],
    fitnessProgress: [],
    notifications: [],
    auditLogs: [],
    settings: {
      id: 'default',
      gymName: 'MUFSA GYM',
      tagline: 'TRAIN HARD. STAY STRONG.',
      logoUrl: '',
      address: 'Anamalai',
      contactNumber: '+91 98765 43210',
      whatsappNumber: '919876543210',
      email: 'contact@mufsagym.com',
      openingTime: '05:30 AM',
      closingTime: '10:30 PM',
      registrationTerms:
        'All members must wear proper training attire, re-rack weights after use, maintain floor hygiene, and consult a qualified physician before beginning high-intensity exercise. Membership fees are non-transferable.',
      privacyPolicy:
        'MUFSA GYM collects personal, contact, and optional medical details strictly for membership administration, workout safety, and emergency contact purposes. Your data is never sold or disclosed to other members.',
      receiptFooter:
        'Thank you for training with MUFSA GYM. Fees once paid are non-refundable and non-transferable.',
      receiptPrefix: 'RCP',
      reminderTemplate:
        'Hello [Member Name],\n\nGreetings from MUFSA GYM!\n\nYour gym membership expires on [Expiry Date]. Please renew your membership to continue your fitness journey.\n\nThank you,\nMUFSA GYM.',
      publicRegistrationUrl: appUrl ? `${appUrl}/register` : '',
      updatedAt: now,
    },
    whatsappConnection: {
      id: 'default',
      status: 'not_connected',
      businessName: 'MUFSA GYM',
      displayPhoneNumber: '',
      phoneNumberId: '',
      wabaId: '',
      verificationStatus: 'NOT_VERIFIED',
      qualityRating: '',
      tokenExpiresAt: null,
      lastHealthCheckAt: null,
      lastError: '',
      credentialSource: 'none',
      connectedAt: null,
      disconnectedAt: null,
      updatedAt: now,
    },
    whatsappSecret: null,
    whatsappSettings: {
      id: 'default',
      messagingMode:
        process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
          ? 'automatic'
          : 'manual',
      automationEnabled: true,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      reminderOffsets: [0],
      sendTimeHHMM: '09:00',
      timezone: 'Asia/Kolkata',
      ownerContactNumber: '+91 98765 43210',
      updatedAt: now,
    },
    whatsappTemplates: createDefaultWhatsAppTemplates(now),
    whatsappConsents: [],
    whatsappQueue: [],
    whatsappLogs: [],
    whatsappWebhookVerifyToken: crypto.randomBytes(24).toString('hex'),
  };
}

/**
 * Ensures pre-existing JSON stores seamlessly gain WhatsApp automation defaults
 * without deleting or modifying any existing customer, member, or payment data.
 */
function ensureWhatsAppDefaults(state: DatabaseState): boolean {
  const now = new Date().toISOString();
  let changed = false;

  if (!state.whatsappConnection) {
    state.whatsappConnection = {
      id: 'default',
      status: 'not_connected',
      businessName: state.settings?.gymName || 'MUFSA GYM',
      displayPhoneNumber: '',
      phoneNumberId: '',
      wabaId: '',
      verificationStatus: 'NOT_VERIFIED',
      qualityRating: '',
      tokenExpiresAt: null,
      lastHealthCheckAt: null,
      lastError: '',
      credentialSource: 'none',
      connectedAt: null,
      disconnectedAt: null,
      updatedAt: now,
    };
    changed = true;
  }
  if (state.whatsappSecret === undefined) {
    state.whatsappSecret = null;
    changed = true;
  }
  if (!state.whatsappSettings) {
    state.whatsappSettings = {
      id: 'default',
      messagingMode:
        process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
          ? 'automatic'
          : 'manual',
      automationEnabled: true,
      welcomeEnabled: true,
      feesReminderEnabled: true,
      reminderOffsets: [0],
      sendTimeHHMM: '09:00',
      timezone: 'Asia/Kolkata',
      ownerContactNumber: state.settings?.contactNumber || '+91 98765 43210',
      updatedAt: now,
    };
    changed = true;
  } else if (!state.whatsappSettings.messagingMode) {
    const connected = state.whatsappConnection?.status === 'connected';
    state.whatsappSettings.messagingMode = connected ? 'automatic' : 'manual';
    changed = true;
  }
  if (!state.whatsappWebhookVerifyToken) {
    state.whatsappWebhookVerifyToken = crypto.randomBytes(24).toString('hex');
    changed = true;
  }
  if (!Array.isArray(state.whatsappTemplates) || state.whatsappTemplates.length === 0) {
    state.whatsappTemplates = createDefaultWhatsAppTemplates(now);
    changed = true;
  } else {
    const defaults = createDefaultWhatsAppTemplates(now);
    for (const def of defaults) {
      if (!state.whatsappTemplates.some((t) => t.category === def.category)) {
        state.whatsappTemplates.push(def);
        changed = true;
      }
    }
  }
  if (!Array.isArray(state.whatsappConsents)) {
    state.whatsappConsents = [];
    changed = true;
  }
  if (!Array.isArray(state.whatsappQueue)) {
    state.whatsappQueue = [];
    changed = true;
  }
  if (!Array.isArray(state.whatsappLogs)) {
    state.whatsappLogs = [];
    changed = true;
  }

  // Ensure existing members have normalized E.164 WhatsApp number (consent stays false by default unless opted in!)
  for (const m of state.members) {
    if (!m.whatsappNumberE164 && m.whatsappNumber) {
      const e164 = normalizeWhatsAppE164(m.whatsappNumber, m.whatsappCountryCode || '+91');
      if (e164) {
        m.whatsappCountryCode = m.whatsappCountryCode || '+91';
        m.whatsappNumberE164 = e164;
        if (m.whatsappOptIn === undefined) m.whatsappOptIn = false;
        if (m.whatsappOptedOut === undefined) m.whatsappOptedOut = false;
        changed = true;
      }
    }
  }

  return changed;
}

let cachedState: DatabaseState | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

function ensureDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
    // Read-only filesystem (e.g. serverless): keep running with in-memory state.
  }
}

function getSupabaseServerClient(): SupabaseClient | null {
  if (!isSupabaseServerConfigured()) return null;
  const url = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
  // Use the Vercel integration's server credential only for its own project.
  // Never forward this key to a different host or put it in a VITE_ variable.
  const integrationUrl = process.env.DATABASE_GYM_CLIENTS_SUPABASE_URL?.trim().replace(/\/$/, '');
  const integrated = integrationUrl === url && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)
    ? process.env.DATABASE_GYM_CLIENTS_SUPABASE_SERVICE_ROLE_KEY?.trim()
    : undefined;
  const serverKey = integrated || process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  return createClient(url, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function s(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function parseCounterFromCode(code: string, prefix: string): number {
  const m = String(code || '').match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

// ---------------------------------------------------------------------------
// Supabase <-> DatabaseState mapping
// ---------------------------------------------------------------------------

async function loadStateFromSupabase(sb: SupabaseClient): Promise<DatabaseState> {
  const now = new Date().toISOString();
  const [
    plansRes,
    regsRes,
    membersRes,
    membershipsRes,
    paymentsRes,
    attendanceRes,
    progressRes,
    notifsRes,
    settingsRes,
    auditRes,
    connRes,
    waSettingsRes,
    waTemplatesRes,
    waConsentsRes,
    waQueueRes,
    waLogsRes,
  ] = await Promise.all([
    sb.from('membership_plans').select('*'),
    sb.from('registrations').select('*').order('submitted_at', { ascending: false }),
    sb.from('members').select('*'),
    sb.from('memberships').select('*'),
    sb.from('payments').select('*'),
    sb.from('attendance').select('*'),
    sb.from('fitness_progress').select('*'),
    sb.from('notifications').select('*'),
    sb.from('gym_settings').select('*').eq('id', 'default').maybeSingle(),
    sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(500),
    sb.from('whatsapp_connections').select('*').eq('id', 'default').maybeSingle(),
    sb.from('whatsapp_settings').select('*').eq('id', 'default').maybeSingle(),
    sb.from('whatsapp_templates').select('*'),
    sb.from('whatsapp_consents').select('*'),
    sb.from('whatsapp_message_queue').select('*'),
    sb.from('whatsapp_message_logs').select('*'),
  ]);

  for (const [table, result] of Object.entries({ registrations: regsRes, members: membersRes, membership_plans: plansRes })) {
    if (result.error || !result.data) {
      console.error('[gym] READ_FAILED', table, result.error?.code);
      throw new Error('Unable to read gym records.');
    }
  }

  // Seed plans if empty
  let plans = plansRes.data || [];
  if (plans.length === 0) {
    const defaults = createInitialState().membershipPlans;
    await sb.from('membership_plans').insert(
      defaults.map((p) => ({
        id: p.id,
        name: p.name,
        duration_months: p.durationMonths,
        price: p.price,
        description: p.description,
        personal_training_included: p.personalTrainingIncluded,
        is_active: p.isActive,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
      })),
    );
    const { data: reloaded } = await sb.from('membership_plans').select('*');
    plans = reloaded || [];
  }

  // Seed settings if missing
  let settingsRow = settingsRes.data;
  if (!settingsRow) {
    const seed = createInitialState().settings;
    await sb.from('gym_settings').insert({
      id: 'default',
      gym_name: seed.gymName,
      tagline: seed.tagline,
      logo_url: seed.logoUrl,
      address: seed.address,
      contact_number: seed.contactNumber,
      whatsapp_number: seed.whatsappNumber,
      email: seed.email,
      opening_time: seed.openingTime,
      closing_time: seed.closingTime,
      registration_terms: seed.registrationTerms,
      privacy_policy: seed.privacyPolicy,
      receipt_footer: seed.receiptFooter,
      receipt_prefix: seed.receiptPrefix,
      reminder_template: seed.reminderTemplate,
      public_registration_url: seed.publicRegistrationUrl,
      updated_at: seed.updatedAt,
    });
    const { data: reloaded } = await sb.from('gym_settings').select('*').eq('id', 'default').maybeSingle();
    settingsRow = reloaded;
  }

  // Seed whatsapp connection/settings/templates if missing
  let connRow = connRes.data;
  if (!connRow) {
    await sb.from('whatsapp_connections').insert({ id: 'default', status: 'not_connected', business_name: 'MUFSA GYM' });
    const { data } = await sb.from('whatsapp_connections').select('*').eq('id', 'default').maybeSingle();
    connRow = data;
  }
  let waSettingsRow = waSettingsRes.data;
  if (!waSettingsRow) {
    await sb.from('whatsapp_settings').insert({ id: 'default' });
    const { data } = await sb.from('whatsapp_settings').select('*').eq('id', 'default').maybeSingle();
    waSettingsRow = data;
  }
  let waTemplates = waTemplatesRes.data || [];
  if (waTemplates.length === 0) {
    const defaults = createDefaultWhatsAppTemplates(now);
    await sb.from('whatsapp_templates').insert(
      defaults.map((t) => ({
        id: t.id,
        category: t.category,
        name: t.name,
        meta_template_name: t.metaTemplateName,
        language: t.language,
        body: t.body,
        approved_body: t.approvedBody,
        default_body: t.defaultBody,
        enabled: t.enabled,
        approval_status: t.approvalStatus,
        meta_template_id: t.metaTemplateId,
        rejection_reason: t.rejectionReason,
        last_submitted_at: t.lastSubmittedAt,
        last_approved_at: t.lastApprovedAt,
        version: t.version,
        updated_at: t.updatedAt,
      })),
    );
    const { data } = await sb.from('whatsapp_templates').select('*');
    waTemplates = data || [];
  }

  // Map members with code lookup
  const membersRaw = membersRes.data || [];
  const membersMap = new Map<string, any>();
  for (const m of membersRaw) membersMap.set(m.id, m);

  const membershipsRaw = membershipsRes.data || [];
  const paymentsRaw = paymentsRes.data || [];

  // Build payments with memberCode/memberName
  const payments: Payment[] = paymentsRaw.map((p: any) => {
    const m = membersMap.get(p.member_id);
    return {
      id: p.id,
      receiptNumber: p.receipt_number,
      memberId: p.member_id,
      memberCode: m?.member_code || '',
      memberName: m?.full_name || '',
      membershipId: p.membership_id,
      amount: n(p.amount),
      paymentMethod: p.payment_method,
      transactionRef: s(p.transaction_ref),
      paymentDate: s(p.payment_date),
      notes: s(p.notes),
      idempotencyKey: p.idempotency_key,
      createdBy: s(p.created_by),
      createdAt: s(p.created_at),
    };
  });

  // Attendance with memberCode/memberName
  const attendanceRaw = attendanceRes.data || [];
  const attendance: AttendanceRecord[] = attendanceRaw.map((a: any) => {
    const m = membersMap.get(a.member_id);
    return {
      id: a.id,
      memberId: a.member_id,
      memberCode: m?.member_code || '',
      memberName: m?.full_name || '',
      date: s(a.attendance_date),
      checkInTime: s(a.check_in_time),
      checkOutTime: a.check_out_time ?? null,
      membershipStatusAtCheckIn: a.membership_status_at_check_in,
      createdAt: s(a.created_at),
    };
  });

  const state: DatabaseState = {
    version: 2,
    counters: {
      regSeq: (regsRes.data || []).reduce(
        (max: number, r: any) => Math.max(max, parseCounterFromCode(r.registration_code, 'REG')),
        0,
      ),
      memberSeq: membersRaw.reduce(
        (max: number, m: any) => Math.max(max, parseCounterFromCode(m.member_code, 'MFG')),
        0,
      ),
      receiptSeq: paymentsRaw.reduce((max: number, p: any) => {
        const code = s(p.receipt_number);
        const m = code.match(/(\d+)$/);
        return Math.max(max, m ? parseInt(m[1], 10) : 0);
      }, 0),
    },
    adminCredentials: [],
    membershipPlans: (plans || []).map((p: any) => ({
      id: p.id,
      name: p.name,
      durationMonths: n(p.duration_months),
      price: n(p.price),
      description: s(p.description),
      personalTrainingIncluded: Boolean(p.personal_training_included),
      isActive: Boolean(p.is_active),
      createdAt: s(p.created_at),
      updatedAt: s(p.updated_at),
    })),
    registrations: (regsRes.data || []).map((r: any) => ({
      id: r.id,
      registrationCode: r.registration_code,
      fullName: r.full_name,
      dateOfBirth: s(r.date_of_birth),
      age: n(r.age),
      gender: r.gender,
      mobileNumber: r.mobile_number,
      whatsappNumber: r.whatsapp_number,
      whatsappCountryCode: s(r.whatsapp_country_code) || '+91',
      whatsappNumberE164: r.whatsapp_number_e164 ?? undefined,
      whatsappOptIn: Boolean(r.whatsapp_opt_in),
      whatsappConsentAt: r.whatsapp_consent_at ?? null,
      whatsappOptedOut: Boolean(r.whatsapp_opted_out),
      whatsappOptedOutAt: r.whatsapp_opted_out_at ?? null,
      email: s(r.email),
      address: r.address,
      emergencyContactName: r.emergency_contact_name,
      emergencyContactNumber: r.emergency_contact_number,
      profilePhotoUrl: s(r.profile_photo_url),
      heightCm: n(r.height_cm),
      weightKg: n(r.weight_kg),
      bmi: r.bmi ?? null,
      fitnessGoal: r.fitness_goal,
      previousGymExperience: Boolean(r.previous_gym_experience),
      experienceDuration: s(r.experience_duration),
      personalTrainerRequired: Boolean(r.personal_trainer_required),
      preferredWorkoutTime: r.preferred_workout_time,
      medicalConditions: s(r.medical_conditions),
      previousInjuries: s(r.previous_injuries),
      preferredJoiningDate: s(r.preferred_joining_date),
      preferredPlanId: r.preferred_plan_id || '',
      preferredPlanName: s(r.preferred_plan_name),
      batch: r.batch,
      additionalNotes: s(r.additional_notes),
      privacyConsent: Boolean(r.privacy_consent),
      termsAccepted: Boolean(r.terms_accepted),
      status: r.status,
      rejectionReason: s(r.rejection_reason),
      approvedMemberId: r.approved_member_id ?? null,
      submittedAt: s(r.submitted_at),
      updatedAt: s(r.updated_at),
    })),
    members: membersRaw.map((m: any) => ({
      id: m.id,
      memberCode: m.member_code,
      registrationId: m.registration_id ?? null,
      fullName: m.full_name,
      dateOfBirth: s(m.date_of_birth),
      age: n(m.age),
      gender: m.gender,
      mobileNumber: m.mobile_number,
      whatsappNumber: m.whatsapp_number,
      whatsappCountryCode: s(m.whatsapp_country_code) || '+91',
      whatsappNumberE164: m.whatsapp_number_e164 ?? undefined,
      whatsappOptIn: Boolean(m.whatsapp_opt_in),
      whatsappConsentAt: m.whatsapp_consent_at ?? null,
      whatsappOptedOut: Boolean(m.whatsapp_opted_out),
      whatsappOptedOutAt: m.whatsapp_opted_out_at ?? null,
      email: s(m.email),
      address: m.address,
      emergencyContactName: m.emergency_contact_name,
      emergencyContactNumber: m.emergency_contact_number,
      profilePhotoUrl: s(m.profile_photo_url),
      heightCm: n(m.height_cm),
      weightKg: n(m.weight_kg),
      bmi: m.bmi ?? null,
      fitnessGoal: m.fitness_goal,
      previousGymExperience: Boolean(m.previous_gym_experience),
      experienceDuration: s(m.experience_duration),
      personalTrainerRequired: Boolean(m.personal_trainer_required),
      preferredWorkoutTime: s(m.preferred_workout_time),
      medicalConditions: s(m.medical_conditions),
      previousInjuries: s(m.previous_injuries),
      assignedTrainer: s(m.assigned_trainer),
      joiningDate: s(m.joining_date),
      batch: m.batch,
      adminNotes: s(m.admin_notes),
      isArchived: Boolean(m.is_archived),
      createdAt: s(m.created_at),
      updatedAt: s(m.updated_at),
    })),
    memberships: membershipsRaw.map((ms: any) => ({
      id: ms.id,
      memberId: ms.member_id,
      planId: ms.plan_id || '',
      planName: ms.plan_name,
      durationMonths: n(ms.duration_months),
      startDate: s(ms.start_date),
      expiryDate: s(ms.expiry_date),
      basePrice: n(ms.base_price),
      discount: n(ms.discount),
      finalAmount: n(ms.final_amount),
      status: ms.status,
      createdAt: s(ms.created_at),
      updatedAt: s(ms.updated_at),
    })),
    payments,
    attendance,
    fitnessProgress: (progressRes.data || []).map((fp: any) => ({
      id: fp.id,
      memberId: fp.member_id,
      recordedDate: s(fp.recorded_date),
      weightKg: n(fp.weight_kg),
      heightCm: n(fp.height_cm),
      bmi: fp.bmi ?? null,
      notes: s(fp.notes),
      createdAt: s(fp.created_at),
    })),
    notifications: (notifsRes.data || []).map((n: any) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      referenceId: n.reference_id ?? null,
      isRead: Boolean(n.is_read),
      createdAt: s(n.created_at),
    })),
    auditLogs: (auditRes.data || []).map((a: any) => ({
      id: a.id,
      actorEmail: a.actor_email,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      summary: a.summary,
      createdAt: s(a.created_at),
    })),
    settings: settingsRow
      ? {
          id: settingsRow.id || 'default',
          gymName: s(settingsRow.gym_name) || 'MUFSA GYM',
          tagline: s(settingsRow.tagline),
          logoUrl: s(settingsRow.logo_url),
          address: s(settingsRow.address),
          contactNumber: s(settingsRow.contact_number),
          whatsappNumber: s(settingsRow.whatsapp_number),
          email: s(settingsRow.email),
          openingTime: s(settingsRow.opening_time),
          closingTime: s(settingsRow.closing_time),
          registrationTerms: s(settingsRow.registration_terms),
          privacyPolicy: s(settingsRow.privacy_policy),
          receiptFooter: s(settingsRow.receipt_footer),
          receiptPrefix: s(settingsRow.receipt_prefix) || 'RCP',
          reminderTemplate: s(settingsRow.reminder_template),
          publicRegistrationUrl: s(settingsRow.public_registration_url),
          updatedAt: s(settingsRow.updated_at),
        }
      : createInitialState().settings,
    whatsappConnection: connRow
      ? {
          id: connRow.id || 'default',
          status: connRow.status || 'not_connected',
          businessName: s(connRow.business_name) || 'MUFSA GYM',
          displayPhoneNumber: s(connRow.display_phone_number),
          phoneNumberId: s(connRow.phone_number_id),
          wabaId: s(connRow.waba_id),
          verificationStatus: s(connRow.verification_status) || 'NOT_VERIFIED',
          qualityRating: s(connRow.quality_rating),
          tokenExpiresAt: connRow.token_expires_at ?? null,
          lastHealthCheckAt: connRow.last_health_check_at ?? null,
          lastError: s(connRow.last_error),
          credentialSource: connRow.credential_source || 'none',
          connectedAt: connRow.connected_at ?? null,
          disconnectedAt: connRow.disconnected_at ?? null,
          updatedAt: s(connRow.updated_at),
        }
      : createInitialState().whatsappConnection,
    whatsappSecret: connRow
      ? {
          connectionId: connRow.id || 'default',
          encryptedAccessToken: s(connRow.encrypted_access_token),
          iv: s(connRow.token_iv),
          authTag: s(connRow.token_auth_tag),
          updatedAt: s(connRow.updated_at),
        }
      : null,
    whatsappSettings: waSettingsRow
      ? {
          id: waSettingsRow.id || 'default',
          messagingMode:
            process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID ? 'automatic' : 'manual',
          automationEnabled: waSettingsRow.automation_enabled !== false,
          welcomeEnabled: waSettingsRow.welcome_enabled !== false,
          feesReminderEnabled: waSettingsRow.fees_reminder_enabled !== false,
          reminderOffsets: Array.isArray(waSettingsRow.reminder_offsets)
            ? waSettingsRow.reminder_offsets
            : [0],
          sendTimeHHMM: s(waSettingsRow.send_time_hhmm) || '09:00',
          timezone: s(waSettingsRow.timezone) || 'Asia/Kolkata',
          ownerContactNumber: s(waSettingsRow.owner_contact_number) || '+91 98765 43210',
          updatedAt: s(waSettingsRow.updated_at),
        }
      : createInitialState().whatsappSettings,
    whatsappTemplates: (waTemplates || []).map((t: any) => ({
      id: t.id,
      category: t.category,
      name: t.name,
      metaTemplateName: s(t.meta_template_name),
      language: s(t.language) || 'en',
      body: s(t.body),
      approvedBody: s(t.approved_body),
      defaultBody: s(t.default_body),
      enabled: t.enabled !== false,
      approvalStatus: t.approval_status || 'Draft',
      metaTemplateId: s(t.meta_template_id),
      rejectionReason: s(t.rejection_reason),
      lastSubmittedAt: t.last_submitted_at ?? null,
      lastApprovedAt: t.last_approved_at ?? null,
      version: n(t.version) || 1,
      updatedAt: s(t.updated_at),
    })),
    whatsappConsents: (waConsentsRes.data || []).map((c: any) => ({
      id: c.id,
      memberId: c.member_id ?? null,
      registrationId: c.registration_id ?? null,
      fullName: s(c.full_name),
      whatsappNumberE164: c.whatsapp_number_e164,
      countryCode: s(c.country_code) || '+91',
      consentStatus: Boolean(c.consent_status),
      consentAt: c.consent_at ?? null,
      optedOut: Boolean(c.opted_out),
      optedOutAt: c.opted_out_at ?? null,
      optOutReason: s(c.opt_out_reason),
      source: c.source || 'registration',
      updatedAt: s(c.updated_at),
    })),
    whatsappQueue: (waQueueRes.data || []).map((q: any) => ({
      id: q.id,
      dedupeKey: q.dedupe_key,
      messageType: q.message_type,
      memberId: q.member_id ?? null,
      memberCode: s(q.member_code),
      customerName: s(q.customer_name),
      membershipId: q.membership_id ?? null,
      recipientE164: q.recipient_e164,
      templateId: q.template_id ?? null,
      templateName: s(q.template_name),
      renderedBody: s(q.rendered_body),
      metaParameterValues: Array.isArray(q.meta_parameter_values) ? q.meta_parameter_values : [],
      dueDate: q.due_date ?? null,
      offsetDays: q.offset_days ?? null,
      scheduledFor: s(q.scheduled_for),
      status: q.status,
      attempts: n(q.attempts),
      maxAttempts: n(q.max_attempts) || 3,
      nextAttemptAt: q.next_attempt_at ?? null,
      lastError: s(q.last_error),
      logId: q.log_id ?? null,
      createdAt: s(q.created_at),
      updatedAt: s(q.updated_at),
    })),
    whatsappLogs: (waLogsRes.data || []).map((l: any) => ({
      id: l.id,
      queueId: l.queue_id ?? null,
      dedupeKey: s(l.dedupe_key),
      wamid: s(l.wamid),
      channel: l.channel === 'manual_wa_me' ? 'manual_wa_me' : 'cloud_api',
      messageType: l.message_type,
      memberId: l.member_id ?? null,
      memberCode: s(l.member_code),
      customerName: s(l.customer_name),
      membershipId: l.membership_id ?? null,
      recipientE164: l.recipient_e164,
      templateName: s(l.template_name),
      messagePreview: s(l.message_preview),
      scheduledDate: l.scheduled_date ?? null,
      sentAt: l.sent_at ?? null,
      deliveredAt: l.delivered_at ?? null,
      readAt: l.read_at ?? null,
      failedAt: l.failed_at ?? null,
      deliveryStatus: l.delivery_status,
      readStatus: l.read_status || 'Not Read',
      failureReason: s(l.failure_reason),
      metaErrorCode: s(l.meta_error_code),
      attempts: n(l.attempts),
      createdAt: s(l.created_at),
      updatedAt: s(l.updated_at),
    })),
    whatsappWebhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || crypto.randomBytes(24).toString('hex'),
  };

  // A read must never write stale rows back over newer submissions.
  ensureWhatsAppDefaults(state);
  return state;
}

function registrationRow(r: DatabaseState['registrations'][number]) {
  return {
    id: r.id,
    registration_code: r.registrationCode,
    full_name: r.fullName,
    date_of_birth: r.dateOfBirth,
    age: r.age,
    gender: r.gender,
    mobile_number: r.mobileNumber,
    whatsapp_number: r.whatsappNumber,
    whatsapp_country_code: r.whatsappCountryCode || '+91',
    whatsapp_number_e164: r.whatsappNumberE164 ?? null,
    whatsapp_opt_in: Boolean(r.whatsappOptIn),
    whatsapp_consent_at: r.whatsappConsentAt ?? null,
    whatsapp_opted_out: Boolean(r.whatsappOptedOut),
    whatsapp_opted_out_at: r.whatsappOptedOutAt ?? null,
    email: r.email,
    address: r.address,
    emergency_contact_name: r.emergencyContactName,
    emergency_contact_number: r.emergencyContactNumber,
    profile_photo_url: r.profilePhotoUrl,
    height_cm: r.heightCm,
    weight_kg: r.weightKg,
    bmi: r.bmi,
    fitness_goal: r.fitnessGoal,
    previous_gym_experience: r.previousGymExperience,
    experience_duration: r.experienceDuration,
    personal_trainer_required: r.personalTrainerRequired,
    preferred_workout_time: r.preferredWorkoutTime,
    medical_conditions: r.medicalConditions,
    previous_injuries: r.previousInjuries,
    preferred_joining_date: r.preferredJoiningDate,
    preferred_plan_id: r.preferredPlanId || null,
    preferred_plan_name: r.preferredPlanName,
    batch: r.batch,
    additional_notes: r.additionalNotes,
    privacy_consent: r.privacyConsent,
    terms_accepted: r.termsAccepted,
    status: r.status,
    rejection_reason: r.rejectionReason,
    approved_member_id: r.approvedMemberId,
    submitted_at: r.submittedAt,
    updated_at: r.updatedAt,
    };
}

function notificationRow(n: DatabaseState['notifications'][number]) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    reference_id: n.referenceId,
    is_read: n.isRead,
    created_at: n.createdAt,
    };
}

function consentRow(c: DatabaseState['whatsappConsents'][number]) {
  return {
    id: c.id,
    member_id: c.memberId,
    registration_id: c.registrationId,
    full_name: c.fullName,
    whatsapp_number_e164: c.whatsappNumberE164,
    country_code: c.countryCode,
    consent_status: c.consentStatus,
    consent_at: c.consentAt,
    opted_out: c.optedOut,
    opted_out_at: c.optedOutAt,
    opt_out_reason: c.optOutReason,
    source: c.source,
    updated_at: c.updatedAt,
    };
}

export async function pendingSummary() {
  const sb = getSupabaseServerClient();
  if (!sb) {
    const rows = (await loadState()).registrations.filter(r => r.status === 'Pending Approval');
    return { count: rows.length, latest: rows[0]?.id ?? null };
  }
  const { data, count, error } = await sb.from('registrations')
    .select('id', { count: 'exact' }).eq('status', 'Pending Approval')
    .order('submitted_at', { ascending: false }).limit(1);
  if (error || count == null) throw new Error('Pending count unavailable');
  return { count, latest: data?.[0]?.id ?? null };
}

// Only insert the new submission. Never upsert the complete member database from a public request.
export async function saveSubmission(state: DatabaseState, registration: Registration) {
  const sb = getSupabaseServerClient();
  if (!sb) {
    await persistState(state);
    return;
  }
  const row = registrationRow(registration);
  const { data, error } = await sb.from('registrations').insert(row)
    .select('id,registration_code').single();
  if (error || !data || data.id !== registration.id || data.registration_code !== registration.registrationCode) {
    console.error('[gym] REGISTRATION_INSERT_FAILED', error?.code);
    if (error?.code === '23505') throw new Error('REGISTRATION_CONFLICT');
    // Expose only fixed support codes, never database messages or credentials.
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
    const publicKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
    if (key && (key === publicKey || key.startsWith('sb_publishable_'))) {
      throw new Error('REG_CONFIG');
    }
    if (error?.code === '42501') throw new Error('REG_ACCESS');
    if (error?.code === '23514') throw new Error('REG_CHECK');
    if (error?.code === '23502') throw new Error('REG_REQUIRED');
    if (error?.code === 'PGRST204' || error?.code === '42703') throw new Error('REG_SCHEMA');
    if (error?.code === '23503') throw new Error('REG_PLAN');
    throw new Error('REG_WRITE');
  }
  const consent = state.whatsappConsents.find(c => c.registrationId === registration.id);
  const note = state.notifications.find(n => n.referenceId === registration.id);
  // A failure here cannot undo a committed registration. Never invite a duplicate submission.
  try {
    if (consent) {
      const result = await sb.from('whatsapp_consents').upsert(consentRow(consent), { onConflict: 'id' });
      if (result.error) console.error('[gym] CONSENT_SAVE_FAILED', result.error.code);
    }
    if (note) {
      const result = await sb.from('notifications').insert(notificationRow(note));
      if (result.error) console.error('[gym] NOTIFICATION_SAVE_FAILED', result.error.code);
    }
  } catch {
    console.error('[gym] REGISTRATION_FOLLOWUP_FAILED');
  }
}

function checkWrite(table: string, result: { error: { code?: string } | null }): void {
  if (!result.error) return;
  // Avoid logging row values or exposing database details to the client.
  console.error('[store] Supabase write failed', table, result.error.code);
  throw new Error('Unable to save gym records.');
}

async function persistStateToSupabase(sb: SupabaseClient, state: DatabaseState): Promise<void> {
  // membership plans
  if (state.membershipPlans.length) {
    checkWrite('membership_plans', await sb.from('membership_plans').upsert(
      state.membershipPlans.map((p) => ({
        id: p.id,
        name: p.name,
        duration_months: p.durationMonths,
        price: p.price,
        description: p.description,
        personal_training_included: p.personalTrainingIncluded,
        is_active: p.isActive,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // members
  if (state.members.length) {
    checkWrite('members', await sb.from('members').upsert(
      state.members.map((m) => ({
        id: m.id,
        member_code: m.memberCode,
        registration_id: m.registrationId,
        full_name: m.fullName,
        date_of_birth: m.dateOfBirth,
        age: m.age,
        gender: m.gender,
        mobile_number: m.mobileNumber,
        whatsapp_number: m.whatsappNumber,
        whatsapp_country_code: m.whatsappCountryCode || '+91',
        whatsapp_number_e164: m.whatsappNumberE164 ?? null,
        whatsapp_opt_in: Boolean(m.whatsappOptIn),
        whatsapp_consent_at: m.whatsappConsentAt ?? null,
        whatsapp_opted_out: Boolean(m.whatsappOptedOut),
        whatsapp_opted_out_at: m.whatsappOptedOutAt ?? null,
        email: m.email,
        address: m.address,
        emergency_contact_name: m.emergencyContactName,
        emergency_contact_number: m.emergencyContactNumber,
        profile_photo_url: m.profilePhotoUrl,
        height_cm: m.heightCm,
        weight_kg: m.weightKg,
        bmi: m.bmi,
        fitness_goal: m.fitnessGoal,
        previous_gym_experience: m.previousGymExperience,
        experience_duration: m.experienceDuration,
        personal_trainer_required: m.personalTrainerRequired,
        preferred_workout_time: m.preferredWorkoutTime,
        medical_conditions: m.medicalConditions,
        previous_injuries: m.previousInjuries,
        assigned_trainer: m.assignedTrainer,
        joining_date: m.joiningDate,
        batch: m.batch,
        admin_notes: m.adminNotes,
        is_archived: m.isArchived,
        created_at: m.createdAt,
        updated_at: m.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // memberships
  if (state.memberships.length) {
    checkWrite('memberships', await sb.from('memberships').upsert(
      state.memberships.map((ms) => ({
        id: ms.id,
        member_id: ms.memberId,
        plan_id: ms.planId || null,
        plan_name: ms.planName,
        duration_months: ms.durationMonths,
        start_date: ms.startDate,
        expiry_date: ms.expiryDate,
        base_price: ms.basePrice,
        discount: ms.discount,
        final_amount: ms.finalAmount,
        status: ms.status,
        created_at: ms.createdAt,
        updated_at: ms.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // payments
  if (state.payments.length) {
    checkWrite('payments', await sb.from('payments').upsert(
      state.payments.map((p) => ({
        id: p.id,
        receipt_number: p.receiptNumber,
        member_id: p.memberId,
        membership_id: p.membershipId,
        amount: p.amount,
        payment_method: p.paymentMethod,
        transaction_ref: p.transactionRef,
        payment_date: p.paymentDate,
        notes: p.notes,
        idempotency_key: p.idempotencyKey,
        created_by: p.createdBy,
        created_at: p.createdAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // Approval references an existing registration. Save the member, membership
  // and initial payment before recording the approved member ID.
  // registrations
  if (state.registrations.length) {
    checkWrite('registrations', await sb.from('registrations').upsert(
      state.registrations.map(registrationRow),
      { onConflict: 'id' },
    ));
  }
  // attendance
  if (state.attendance.length) {
    checkWrite('attendance', await sb.from('attendance').upsert(
      state.attendance.map((a) => ({
        id: a.id,
        member_id: a.memberId,
        attendance_date: a.date,
        check_in_time: a.checkInTime,
        check_out_time: a.checkOutTime,
        membership_status_at_check_in: a.membershipStatusAtCheckIn,
        created_at: a.createdAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // fitness progress
  if (state.fitnessProgress.length) {
    checkWrite('fitness_progress', await sb.from('fitness_progress').upsert(
      state.fitnessProgress.map((fp) => ({
        id: fp.id,
        member_id: fp.memberId,
        recorded_date: fp.recordedDate,
        weight_kg: fp.weightKg,
        height_cm: fp.heightCm,
        bmi: fp.bmi,
        notes: fp.notes,
        created_at: fp.createdAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // notifications
  if (state.notifications.length) {
    checkWrite('notifications', await sb.from('notifications').upsert(
      state.notifications.map(notificationRow),
      { onConflict: 'id' },
    ));
  }
  // settings
  checkWrite('gym_settings', await sb.from('gym_settings').upsert(
    {
      id: state.settings.id || 'default',
      gym_name: state.settings.gymName,
      tagline: state.settings.tagline,
      logo_url: state.settings.logoUrl,
      address: state.settings.address,
      contact_number: state.settings.contactNumber,
      whatsapp_number: state.settings.whatsappNumber,
      email: state.settings.email,
      opening_time: state.settings.openingTime,
      closing_time: state.settings.closingTime,
      registration_terms: state.settings.registrationTerms,
      privacy_policy: state.settings.privacyPolicy,
      receipt_footer: state.settings.receiptFooter,
      receipt_prefix: state.settings.receiptPrefix,
      reminder_template: state.settings.reminderTemplate,
      public_registration_url: state.settings.publicRegistrationUrl,
      updated_at: state.settings.updatedAt,
    },
    { onConflict: 'id' },
  ));
  // audit logs
  if (state.auditLogs.length) {
    checkWrite('audit_logs', await sb.from('audit_logs').upsert(
      state.auditLogs.map((a) => ({
        id: a.id,
        actor_email: a.actorEmail,
        action: a.action,
        entity_type: a.entityType,
        entity_id: a.entityId,
        summary: a.summary,
        created_at: a.createdAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // whatsapp connection + secret
  checkWrite('whatsapp_connections', await sb.from('whatsapp_connections').upsert(
    {
      id: state.whatsappConnection.id || 'default',
      status: state.whatsappConnection.status,
      business_name: state.whatsappConnection.businessName,
      display_phone_number: state.whatsappConnection.displayPhoneNumber,
      phone_number_id: state.whatsappConnection.phoneNumberId,
      waba_id: state.whatsappConnection.wabaId,
      verification_status: state.whatsappConnection.verificationStatus,
      quality_rating: state.whatsappConnection.qualityRating,
      encrypted_access_token: state.whatsappSecret?.encryptedAccessToken || '',
      token_iv: state.whatsappSecret?.iv || '',
      token_auth_tag: state.whatsappSecret?.authTag || '',
      token_expires_at: state.whatsappConnection.tokenExpiresAt,
      credential_source: state.whatsappConnection.credentialSource,
      last_health_check_at: state.whatsappConnection.lastHealthCheckAt,
      last_error: state.whatsappConnection.lastError,
      connected_at: state.whatsappConnection.connectedAt,
      disconnected_at: state.whatsappConnection.disconnectedAt,
      updated_at: state.whatsappConnection.updatedAt,
    },
    { onConflict: 'id' },
  ));
  // whatsapp settings
  checkWrite('whatsapp_settings', await sb.from('whatsapp_settings').upsert(
    {
      id: state.whatsappSettings.id || 'default',
      automation_enabled: state.whatsappSettings.automationEnabled,
      welcome_enabled: state.whatsappSettings.welcomeEnabled,
      fees_reminder_enabled: state.whatsappSettings.feesReminderEnabled,
      reminder_offsets: state.whatsappSettings.reminderOffsets,
      send_time_hhmm: state.whatsappSettings.sendTimeHHMM,
      timezone: state.whatsappSettings.timezone,
      owner_contact_number: state.whatsappSettings.ownerContactNumber,
      updated_at: state.whatsappSettings.updatedAt,
    },
    { onConflict: 'id' },
  ));
  // whatsapp templates
  if (state.whatsappTemplates.length) {
    checkWrite('whatsapp_templates', await sb.from('whatsapp_templates').upsert(
      state.whatsappTemplates.map((t) => ({
        id: t.id,
        category: t.category,
        name: t.name,
        meta_template_name: t.metaTemplateName,
        language: t.language,
        body: t.body,
        approved_body: t.approvedBody,
        default_body: t.defaultBody,
        enabled: t.enabled,
        approval_status: t.approvalStatus,
        meta_template_id: t.metaTemplateId,
        rejection_reason: t.rejectionReason,
        last_submitted_at: t.lastSubmittedAt,
        last_approved_at: t.lastApprovedAt,
        version: t.version,
        updated_at: t.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // whatsapp consents
  if (state.whatsappConsents.length) {
    checkWrite('whatsapp_consents', await sb.from('whatsapp_consents').upsert(
      state.whatsappConsents.map(consentRow),
      { onConflict: 'id' },
    ));
  }
  // whatsapp queue
  if (state.whatsappQueue.length) {
    checkWrite('whatsapp_message_queue', await sb.from('whatsapp_message_queue').upsert(
      state.whatsappQueue.map((q) => ({
        id: q.id,
        dedupe_key: q.dedupeKey,
        message_type: q.messageType,
        member_id: q.memberId,
        member_code: q.memberCode,
        customer_name: q.customerName,
        membership_id: q.membershipId,
        recipient_e164: q.recipientE164,
        template_id: q.templateId,
        template_name: q.templateName,
        rendered_body: q.renderedBody,
        meta_parameter_values: q.metaParameterValues,
        due_date: q.dueDate,
        offset_days: q.offsetDays,
        scheduled_for: q.scheduledFor,
        status: q.status,
        attempts: q.attempts,
        max_attempts: q.maxAttempts,
        next_attempt_at: q.nextAttemptAt,
        last_error: q.lastError,
        log_id: q.logId,
        updated_at: q.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
  // whatsapp logs
  if (state.whatsappLogs.length) {
    checkWrite('whatsapp_message_logs', await sb.from('whatsapp_message_logs').upsert(
      state.whatsappLogs.map((l) => ({
        id: l.id,
        queue_id: l.queueId,
        dedupe_key: l.dedupeKey,
        wamid: l.wamid,
        channel: l.channel || 'cloud_api',
        message_type: l.messageType,
        member_id: l.memberId,
        member_code: l.memberCode,
        customer_name: l.customerName,
        membership_id: l.membershipId,
        recipient_e164: l.recipientE164,
        template_name: l.templateName,
        message_preview: l.messagePreview,
        scheduled_date: l.scheduledDate,
        sent_at: l.sentAt,
        delivered_at: l.deliveredAt,
        read_at: l.readAt,
        failed_at: l.failedAt,
        delivery_status: l.deliveryStatus,
        read_status: l.readStatus,
        failure_reason: l.failureReason,
        meta_error_code: l.metaErrorCode,
        attempts: l.attempts,
        updated_at: l.updatedAt,
      })),
      { onConflict: 'id' },
    ));
  }
}

export async function loadState(): Promise<DatabaseState> {
  const sb = getSupabaseServerClient();
  if (sb) {
    // Never cache across instances; always fetch fresh from Supabase.
    return await loadStateFromSupabase(sb);
  }
  // JSON mode (local dev)
  if (cachedState) return cachedState;
  ensureDir();
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && parsed.settings && Array.isArray(parsed.membershipPlans)) {
        const migrated = ensureWhatsAppDefaults(parsed);
        if (migrated) {
          await persistState(parsed);
        }
        cachedState = parsed;
        return cachedState;
      }
    } catch {
      const backupPath = `${DATA_FILE}.bak-${Date.now()}`;
      try {
        fs.copyFileSync(DATA_FILE, backupPath);
      } catch {
        // ignore backup error
      }
    }
  }
  const initial = createInitialState();
  await persistState(initial);
  cachedState = initial;
  return cachedState;
}

export async function persistState(state: DatabaseState): Promise<void> {
  const sb = getSupabaseServerClient();
  if (sb) {
    // In production (Supabase configured), never silently fall back to memory/JSON.
    await persistStateToSupabase(sb, state);
    return;
  }
  // JSON mode
  try {
    ensureDir();
    const tmpPath = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, DATA_FILE);
  } catch {
    // Read-only filesystem (e.g. serverless): skip persistence, keep in-memory state.
  }
}

/**
 * Serializes all state mutations to provide atomic, race-free updates.
 */
export function withWriteLock<T>(fn: (state: DatabaseState) => T | Promise<T>, save: (state: DatabaseState) => Promise<void> = persistState): Promise<T> {
  const next = writeChain.then(async () => {
    const state = await loadState();
    const result = await fn(state);
    await save(state);
    return result;
  });
  writeChain = next.catch(() => {});
  return next;
}

export function nextRegCode(state: DatabaseState): string {
  state.counters.regSeq += 1;
  return formatSequentialCode('REG', state.counters.regSeq);
}

export function nextMemberCode(state: DatabaseState): string {
  state.counters.memberSeq += 1;
  return formatSequentialCode('MFG', state.counters.memberSeq);
}

export function nextReceiptNumber(state: DatabaseState): string {
  state.counters.receiptSeq += 1;
  const prefix = (state.settings.receiptPrefix || 'RCP').toUpperCase();
  return formatSequentialCode(prefix, state.counters.receiptSeq);
}

export function recordAudit(
  state: DatabaseState,
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
) {
  state.auditLogs.unshift({
    id: crypto.randomUUID(),
    actorEmail,
    action,
    entityType,
    entityId,
    summary,
    createdAt: new Date().toISOString(),
  });
  if (state.auditLogs.length > 500) {
    state.auditLogs.length = 500;
  }
}

export function buildMemberDirectoryRows(state: DatabaseState): MemberDirectoryRow[] {
  const today = getTodayIST();
  const membershipsByMember = new Map<string, Membership[]>();
  for (const ms of state.memberships) {
    const list = membershipsByMember.get(ms.memberId) ?? [];
    list.push(ms);
    membershipsByMember.set(ms.memberId, list);
  }

  const paymentsByMembership = new Map<string, number>();
  for (const p of state.payments) {
    paymentsByMembership.set(p.membershipId, (paymentsByMembership.get(p.membershipId) ?? 0) + p.amount);
  }

  return state.members
    .map((member) => {
      const list = (membershipsByMember.get(member.id) ?? []).sort((a, b) =>
        b.expiryDate.localeCompare(a.expiryDate),
      );
      const currentMembership = list.find((m) => m.status === 'Active') ?? list[0] ?? null;

      const totalFees = currentMembership ? currentMembership.finalAmount : 0;
      const amountPaid = currentMembership
        ? paymentsByMembership.get(currentMembership.id) ?? 0
        : 0;
      const breakdown = calculatePaymentBreakdown(totalFees, 0, amountPaid);
      const stateInfo = computeMembershipState(
        currentMembership?.expiryDate ?? null,
        member.isArchived,
        today,
      );

      return {
        ...member,
        currentMembership,
        planName: currentMembership?.planName ?? '—',
        startDate: currentMembership?.startDate ?? '',
        expiryDate: currentMembership?.expiryDate ?? '',
        remainingDays: stateInfo.remainingDays,
        totalFees,
        amountPaid,
        pendingBalance: breakdown.balance,
        paymentStatus: currentMembership ? breakdown.paymentStatus : 'Unpaid',
        membershipStatus: stateInfo.membershipStatus,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildMemberDetail(state: DatabaseState, memberId: string): MemberDetailPayload | null {
  const rows = buildMemberDirectoryRows(state);
  const member = rows.find((m) => m.id === memberId || m.memberCode === memberId);
  if (!member) return null;

  const memberships = state.memberships
    .filter((ms) => ms.memberId === member.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const payments = state.payments
    .filter((p) => p.memberId === member.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const attendance = state.attendance
    .filter((a) => a.memberId === member.id)
    .sort((a, b) => b.checkInTime.localeCompare(a.checkInTime));
  const progress = state.fitnessProgress
    .filter((fp) => fp.memberId === member.id)
    .sort((a, b) => a.recordedDate.localeCompare(b.recordedDate));

  return { member, memberships, payments, attendance, progress };
}

export function buildDashboardSummary(state: DatabaseState): DashboardSummary {
  const today = getTodayIST();
  const currentMonth = getMonthKeyIST(today);
  const rows = buildMemberDirectoryRows(state);
  const nonArchived = rows.filter((m) => !m.isArchived);

  const activeMembers = nonArchived.filter(
    (m) => m.membershipStatus === 'Active' || m.membershipStatus === 'Expiring Soon',
  ).length;
  const expiredMembers = nonArchived.filter((m) => m.membershipStatus === 'Expired').length;
  const expiringSoonCount = nonArchived.filter((m) => m.membershipStatus === 'Expiring Soon').length;
  const pendingRegistrations = state.registrations.filter(
    (r) => r.status === 'Pending Approval',
  ).length;
  const newMembersThisMonth = nonArchived.filter((m) =>
    m.joiningDate.startsWith(currentMonth),
  ).length;

  const todayAttendanceRecords = state.attendance.filter((a) => a.date === today);
  const currentlyInsideGym = state.attendance.filter((a) => a.checkOutTime === null).length;

  const monthlyRevenue = state.payments
    .filter((p) => p.paymentDate.startsWith(currentMonth))
    .reduce((sum, p) => sum + p.amount, 0);

  const todayCollection = state.payments
    .filter((p) => p.paymentDate === today)
    .reduce((sum, p) => sum + p.amount, 0);

  const totalPendingPayments = nonArchived.reduce((sum, m) => sum + m.pendingBalance, 0);

  // Build 6-month series from real records only
  const months: string[] = [];
  const startMonth = addCalendarMonths(`${currentMonth}-01`, -5);
  for (let i = 0; i < 6; i++) {
    months.push(addCalendarMonths(startMonth, i).slice(0, 7));
  }
  const monthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit' }).format(
      new Date(Date.UTC(y, m - 1, 1)),
    );
  };

  const monthlyRevenueSeries = months.map((ym) => ({
    month: monthLabel(ym),
    revenue: state.payments
      .filter((p) => p.paymentDate.startsWith(ym))
      .reduce((sum, p) => sum + p.amount, 0),
  }));

  const membershipGrowthSeries = months.map((ym) => ({
    month: monthLabel(ym),
    members: state.members.filter((m) => !m.isArchived && m.joiningDate.slice(0, 7) <= ym).length,
  }));

  // Last 7 days attendance
  const dailyAttendanceSeries: Array<{ day: string; checkIns: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(`${today}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - i);
    const key = dt.toISOString().slice(0, 10);
    const label = new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: '2-digit',
      timeZone: 'UTC',
    }).format(dt);
    dailyAttendanceSeries.push({
      day: label,
      checkIns: state.attendance.filter((a) => a.date === key).length,
    });
  }

  // Plan distribution
  const planCounts = new Map<string, number>();
  for (const m of nonArchived) {
    if (m.planName && m.planName !== '—') {
      planCounts.set(m.planName, (planCounts.get(m.planName) ?? 0) + 1);
    }
  }
  const planDistribution = Array.from(planCounts.entries()).map(([name, count]) => ({
    name,
    count,
  }));

  // Payment method distribution
  const methodTotals = new Map<string, number>();
  for (const p of state.payments) {
    methodTotals.set(p.paymentMethod, (methodTotals.get(p.paymentMethod) ?? 0) + p.amount);
  }
  const paymentMethodDistribution = Array.from(methodTotals.entries()).map(([method, amount]) => ({
    method,
    amount,
  }));

  const recentRegistrations = [...state.registrations]
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    .slice(0, 5);

  const recentPayments = [...state.payments]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const upcomingExpirations = nonArchived
    .filter((m) => m.remainingDays !== null && m.remainingDays >= 0 && m.remainingDays <= 15)
    .sort((a, b) => (a.remainingDays ?? 999) - (b.remainingDays ?? 999))
    .slice(0, 6);

  const pendingPaymentAlerts = nonArchived
    .filter((m) => m.pendingBalance > 0)
    .sort((a, b) => b.pendingBalance - a.pendingBalance)
    .slice(0, 6);

  const todaysBirthdays = nonArchived.filter((m) => isBirthdayToday(m.dateOfBirth, today));

  return {
    stats: {
      totalMembers: nonArchived.length,
      activeMembers,
      expiredMembers,
      pendingRegistrations,
      newMembersThisMonth,
      todayAttendance: todayAttendanceRecords.length,
      currentlyInsideGym,
      monthlyRevenue,
      todayCollection,
      totalPendingPayments,
      expiringSoonCount,
    },
    charts: {
      monthlyRevenue: monthlyRevenueSeries,
      membershipGrowth: membershipGrowthSeries,
      dailyAttendance: dailyAttendanceSeries,
      planDistribution,
      paymentMethodDistribution,
    },
    recentRegistrations,
    recentPayments,
    upcomingExpirations,
    pendingPaymentAlerts,
    todaysBirthdays,
  };
}

export function getExpiryBuckets(state: DatabaseState) {
  const today = getTodayIST();
  const rows = buildMemberDirectoryRows(state).filter((m) => !m.isArchived);
  return {
    expiringToday: rows.filter((m) => m.remainingDays === 0),
    within3Days: rows.filter((m) => m.remainingDays !== null && m.remainingDays >= 0 && m.remainingDays <= 3),
    within7Days: rows.filter((m) => m.remainingDays !== null && m.remainingDays >= 0 && m.remainingDays <= 7),
    within15Days: rows.filter((m) => m.remainingDays !== null && m.remainingDays >= 0 && m.remainingDays <= 15),
    expired: rows
      .filter((m) => m.remainingDays !== null && m.remainingDays < 0)
      .sort((a, b) => (b.expiryDate || '').localeCompare(a.expiryDate || '')),
    pendingPayments: rows
      .filter((m) => m.pendingBalance > 0)
      .sort((a, b) => b.pendingBalance - a.pendingBalance),
    referenceDate: today,
  };
}

export function isSupabaseServerConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.SUPABASE_URL.startsWith('https://'),
  );
}

export function getPublicSettings(state: DatabaseState) {
  const s = state.settings;
  return {
    gymName: s.gymName,
    tagline: s.tagline,
    logoUrl: s.logoUrl,
    address: s.address,
    contactNumber: s.contactNumber,
    whatsappNumber: s.whatsappNumber,
    email: s.email,
    openingTime: s.openingTime,
    closingTime: s.closingTime,
    registrationTerms: s.registrationTerms,
    privacyPolicy: s.privacyPolicy,
  };
}

export function countDaysSinceExpiry(expiryDate: string, todayStr: string = getTodayIST()): number {
  if (!expiryDate) return 0;
  const d = diffDays(expiryDate, todayStr);
  return Math.max(0, d);
}
