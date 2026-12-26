export type Gender = 'Male' | 'Female' | 'Other' | 'Prefer not to say';

export type FitnessGoal =
  | 'Weight Loss'
  | 'Weight Gain'
  | 'Muscle Gain'
  | 'Fat Loss'
  | 'Bodybuilding'
  | 'General Fitness'
  | 'Strength Training'
  | 'Other';

export type GymBatch = 'Morning' | 'Evening' | 'Flexible';

export type RegistrationStatus = 'Pending Approval' | 'Approved' | 'Rejected';

export type MembershipStatus = 'Active' | 'Expiring Soon' | 'Expired' | 'Inactive';

export type PaymentStatus = 'Paid' | 'Partially Paid' | 'Unpaid';

export type PaymentMethod = 'Cash' | 'UPI';

export interface AdminProfile {
  id: string;
  email: string;
  fullName: string;
  role: 'owner' | 'admin';
  createdAt: string;
  updatedAt: string;
}

export interface MembershipPlan {
  id: string;
  name: string;
  durationMonths: number;
  price: number;
  description: string;
  personalTrainingIncluded: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Registration {
  id: string;
  registrationCode: string; // REG-000001
  fullName: string;
  dateOfBirth: string;
  age: number;
  gender: Gender;
  mobileNumber: string;
  whatsappNumber: string;
  whatsappCountryCode?: string;
  whatsappNumberE164?: string;
  whatsappOptIn?: boolean;
  whatsappConsentAt?: string | null;
  whatsappOptedOut?: boolean;
  whatsappOptedOutAt?: string | null;
  email: string;
  address: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  profilePhotoUrl: string;
  heightCm: number;
  weightKg: number;
  bmi: number | null;
  fitnessGoal: FitnessGoal;
  previousGymExperience: boolean;
  experienceDuration: string;
  personalTrainerRequired: boolean;
  preferredWorkoutTime: string;
  medicalConditions: string;
  previousInjuries: string;
  preferredJoiningDate: string;
  preferredPlanId: string;
  preferredPlanName: string;
  batch: GymBatch;
  additionalNotes: string;
  privacyConsent: boolean;
  termsAccepted: boolean;
  status: RegistrationStatus;
  rejectionReason: string;
  approvedMemberId: string | null;
  submittedAt: string;
  updatedAt: string;
}

export interface Member {
  id: string;
  memberCode: string; // MFG-000001
  registrationId: string | null;
  fullName: string;
  dateOfBirth: string;
  age: number;
  gender: Gender;
  mobileNumber: string;
  whatsappNumber: string;
  whatsappCountryCode?: string;
  whatsappNumberE164?: string;
  whatsappOptIn?: boolean;
  whatsappConsentAt?: string | null;
  whatsappOptedOut?: boolean;
  whatsappOptedOutAt?: string | null;
  email: string;
  address: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  profilePhotoUrl: string;
  heightCm: number;
  weightKg: number;
  bmi: number | null;
  fitnessGoal: FitnessGoal;
  previousGymExperience: boolean;
  experienceDuration: string;
  personalTrainerRequired: boolean;
  preferredWorkoutTime: string;
  medicalConditions: string;
  previousInjuries: string;
  assignedTrainer: string;
  joiningDate: string;
  batch: GymBatch;
  adminNotes: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  id: string;
  memberId: string;
  planId: string;
  planName: string;
  durationMonths: number;
  startDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  basePrice: number;
  discount: number;
  finalAmount: number;
  status: 'Active' | 'Expired' | 'Cancelled' | 'Superseded';
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  receiptNumber: string; // RCP-000001
  memberId: string;
  memberCode: string;
  memberName: string;
  membershipId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  transactionRef: string;
  paymentDate: string; // YYYY-MM-DD
  notes: string;
  idempotencyKey: string;
  createdBy: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  memberId: string;
  memberCode: string;
  memberName: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  checkInTime: string; // ISO
  checkOutTime: string | null; // ISO
  membershipStatusAtCheckIn: MembershipStatus;
  createdAt: string;
}

export interface FitnessProgress {
  id: string;
  memberId: string;
  recordedDate: string; // YYYY-MM-DD
  weightKg: number;
  heightCm: number;
  bmi: number | null;
  notes: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type: 'registration' | 'payment' | 'expiry' | 'system';
  title: string;
  message: string;
  referenceId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface GymSettings {
  id: string;
  gymName: string;
  tagline: string;
  logoUrl: string;
  address: string;
  contactNumber: string;
  whatsappNumber: string;
  email: string;
  openingTime: string;
  closingTime: string;
  registrationTerms: string;
  privacyPolicy: string;
  receiptFooter: string;
  receiptPrefix: string;
  reminderTemplate: string;
  publicRegistrationUrl: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface MemberDirectoryRow extends Member {
  currentMembership: Membership | null;
  planName: string;
  startDate: string;
  expiryDate: string;
  remainingDays: number | null;
  totalFees: number;
  amountPaid: number;
  pendingBalance: number;
  paymentStatus: PaymentStatus;
  membershipStatus: MembershipStatus;
}

export interface MemberDetailPayload {
  member: MemberDirectoryRow;
  memberships: Membership[];
  payments: Payment[];
  attendance: AttendanceRecord[];
  progress: FitnessProgress[];
}

export interface DashboardSummary {
  stats: {
    totalMembers: number;
    activeMembers: number;
    expiredMembers: number;
    pendingRegistrations: number;
    newMembersThisMonth: number;
    todayAttendance: number;
    currentlyInsideGym: number;
    monthlyRevenue: number;
    todayCollection: number;
    totalPendingPayments: number;
    expiringSoonCount: number;
  };
  charts: {
    monthlyRevenue: Array<{ month: string; revenue: number }>;
    membershipGrowth: Array<{ month: string; members: number }>;
    dailyAttendance: Array<{ day: string; checkIns: number }>;
    planDistribution: Array<{ name: string; count: number }>;
    paymentMethodDistribution: Array<{ method: string; amount: number }>;
  };
  recentRegistrations: Registration[];
  recentPayments: Payment[];
  upcomingExpirations: MemberDirectoryRow[];
  pendingPaymentAlerts: MemberDirectoryRow[];
  todaysBirthdays: MemberDirectoryRow[];
}

export interface AuthStatus {
  mode: 'supabase' | 'server';
  needsSetup: boolean;
  configured: boolean;
  supabaseConfigured: boolean;
  gymName: string;
}

// ============================================================================
// WHATSAPP BUSINESS AUTOMATION TYPES
// ============================================================================

export type WhatsAppConnectionStatus =
  | 'not_connected'
  | 'pending_verification'
  | 'connected'
  | 'token_expired'
  | 'error'
  | 'disconnected';

export type WhatsAppTemplateCategory = 'welcome' | 'fees_reminder' | 'renewal_reminder';

export type WhatsAppTemplateApprovalStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected';

export type WhatsAppReminderOffset = -7 | -3 | -1 | 0 | 1 | 3;

export type WhatsAppMessageType = 'welcome' | 'fees_reminder' | 'renewal_reminder' | 'test';

export type WhatsAppMessageStatus =
  | 'pending'
  | 'scheduled'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'cancelled'
  | 'manual_confirmed';

export type WhatsAppMessagingMode = 'manual' | 'automatic';

export interface WhatsAppConnection {
  id: string;
  status: WhatsAppConnectionStatus;
  businessName: string;
  displayPhoneNumber: string;
  phoneNumberId: string;
  wabaId: string;
  verificationStatus: string;
  qualityRating: string;
  tokenExpiresAt: string | null;
  lastHealthCheckAt: string | null;
  lastError: string;
  credentialSource: 'env' | 'embedded_signup' | 'none';
  connectedAt: string | null;
  disconnectedAt: string | null;
  updatedAt: string;
}

/** Internal encrypted secret record (never sent to frontend!) */
export interface StoredWhatsAppSecret {
  connectionId: string;
  encryptedAccessToken: string;
  iv: string;
  authTag: string;
  updatedAt: string;
}

export interface WhatsAppTemplate {
  id: string;
  category: WhatsAppTemplateCategory;
  name: string;
  metaTemplateName: string;
  language: string;
  body: string;
  approvedBody: string;
  defaultBody: string;
  enabled: boolean;
  approvalStatus: WhatsAppTemplateApprovalStatus;
  metaTemplateId: string;
  rejectionReason: string;
  lastSubmittedAt: string | null;
  lastApprovedAt: string | null;
  version: number;
  updatedAt: string;
}

export interface WhatsAppSettings {
  id: string;
  messagingMode: WhatsAppMessagingMode;
  automationEnabled: boolean; // master pause toggle
  welcomeEnabled: boolean;
  feesReminderEnabled: boolean;
  reminderOffsets: WhatsAppReminderOffset[]; // default [0]
  sendTimeHHMM: string; // e.g. '09:00'
  timezone: string; // 'Asia/Kolkata'
  ownerContactNumber: string;
  updatedAt: string;
}

export interface WhatsAppConsentRecord {
  id: string;
  memberId: string | null;
  registrationId: string | null;
  fullName: string;
  whatsappNumberE164: string;
  countryCode: string;
  consentStatus: boolean;
  consentAt: string | null;
  optedOut: boolean;
  optedOutAt: string | null;
  optOutReason: string;
  source: 'registration' | 'admin' | 'webhook';
  updatedAt: string;
}

export interface WhatsAppMessageQueueItem {
  id: string;
  dedupeKey: string;
  messageType: WhatsAppMessageType;
  memberId: string | null;
  memberCode: string;
  customerName: string;
  membershipId: string | null;
  recipientE164: string;
  templateId: string | null;
  templateName: string;
  renderedBody: string;
  metaParameterValues: string[];
  dueDate: string | null;
  offsetDays: number | null;
  scheduledFor: string; // ISO
  status: WhatsAppMessageStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string | null;
  lastError: string;
  logId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppMessageLog {
  id: string;
  queueId: string | null;
  dedupeKey: string;
  wamid: string; // Official Meta WhatsApp message ID
  channel?: 'cloud_api' | 'manual_wa_me';
  messageType: WhatsAppMessageType;
  memberId: string | null;
  memberCode: string;
  customerName: string;
  membershipId: string | null;
  recipientE164: string;
  templateName: string;
  messagePreview: string;
  scheduledDate: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  deliveryStatus: WhatsAppMessageStatus;
  readStatus: 'Not Read' | 'Read' | 'Unavailable';
  failureReason: string;
  metaErrorCode: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppPublicEnvStatus {
  metaAppIdConfigured: boolean;
  metaAppId: string; // Safe public app ID for Embedded Signup JS SDK
  metaEmbeddedSignupConfigIdConfigured: boolean;
  metaEmbeddedSignupConfigId: string; // Safe public config ID for FB.login
  metaAppSecretConfigured: boolean;
  envAccessTokenConfigured: boolean;
  envPhoneNumberIdConfigured: boolean;
  envWabaIdConfigured: boolean;
  webhookVerifyTokenConfigured: boolean;
  webhookVerifyTokenSource: 'env' | 'generated' | 'none';
  webhookVerifyTokenForAdmin: string; // Returned ONLY on authenticated admin endpoints
  webhookUrlHint: string;
  embeddedSignupReady: boolean;
  cloudApiReady: boolean;
  missingForEmbeddedSignup: string[];
  webhookSubscriptionReady: boolean;
}

export interface WhatsAppManualRecipient {
  memberId: string;
  memberCode: string;
  customerName: string;
  whatsappNumberE164: string;
  planName: string;
  joiningDate: string;
  expiryDate: string;
  dueDate: string;
  totalFees: number;
  amountPaid: number;
  pendingBalance: number;
  remainingDays: number | null;
  membershipStatus: MembershipStatus;
  reminderKind: 'fees_reminder' | 'renewal_reminder';
  optedIn: boolean;
  optedOut: boolean;
  welcomeMessage: string;
  reminderMessage: string;
  welcomeWaLink: string | null;
  reminderWaLink: string | null;
  lastWelcomeManualAt: string | null;
  lastReminderManualAt: string | null;
}

export interface WhatsAppOverviewPayload {
  connection: WhatsAppConnection;
  envStatus: WhatsAppPublicEnvStatus;
  settings: WhatsAppSettings;
  stats: {
    welcomeSent: number;
    feesRemindersSent: number;
    delivered: number;
    read: number;
    failed: number;
    pending: number;
    todaysScheduled: number;
    upcomingReminders: number;
    manualConfirmed: number;
    optedInMembers: number;
    optedOutMembers: number;
  };
  upcomingRemindersPreview: Array<{
    memberId: string;
    memberCode: string;
    customerName: string;
    whatsappNumberE164: string;
    planName: string;
    dueDate: string;
    amountDue: number;
    kind: 'fees_reminder' | 'renewal_reminder';
    offsetDays: number;
    scheduledDate: string;
    optedIn: boolean;
    optedOut: boolean;
  }>;
  recentLogs: WhatsAppMessageLog[];
}

