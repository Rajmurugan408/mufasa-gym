import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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
      id: 'tpl-welcome',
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
      id: 'tpl-fees-reminder',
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
      id: 'tpl-renewal-reminder',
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

export function loadState(): DatabaseState {
  if (cachedState) return cachedState;
  ensureDir();
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && parsed.settings && Array.isArray(parsed.membershipPlans)) {
        const migrated = ensureWhatsAppDefaults(parsed);
        if (migrated) {
          persistState(parsed);
        }
        cachedState = parsed;
        return cachedState;
      }
    } catch {
      // If file is unreadable/corrupt, preserve backup before initializing
      const backupPath = `${DATA_FILE}.bak-${Date.now()}`;
      try {
        fs.copyFileSync(DATA_FILE, backupPath);
      } catch {
        // ignore backup error
      }
    }
  }
  const initial = createInitialState();
  persistState(initial);
  cachedState = initial;
  return cachedState;
}

function persistState(state: DatabaseState) {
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
export function withWriteLock<T>(fn: (state: DatabaseState) => T | Promise<T>): Promise<T> {
  const next = writeChain.then(async () => {
    const state = loadState();
    const result = await fn(state);
    persistState(state);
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
