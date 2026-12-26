import { z } from 'zod';
import { calculateAgeFromDOB, isValidIndianMobile, normalizeIndianMobile } from './gymLogic.ts';

export const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;

export const FITNESS_GOAL_OPTIONS = [
  'Weight Loss',
  'Weight Gain',
  'Muscle Gain',
  'Fat Loss',
  'Bodybuilding',
  'General Fitness',
  'Strength Training',
  'Other',
] as const;

export const BATCH_OPTIONS = ['Morning', 'Evening', 'Flexible'] as const;

export const PAYMENT_METHOD_OPTIONS = [
  'Cash',
  'UPI',
] as const;

const indianPhoneSchema = z
  .string()
  .trim()
  .min(1, 'Mobile number is required')
  .refine((val) => isValidIndianMobile(val), 'Enter a valid 10-digit Indian mobile number')
  .transform((val) => normalizeIndianMobile(val));

const whatsappPhoneSchema = z
  .string()
  .trim()
  .min(6, 'Enter a valid WhatsApp number')
  .max(20, 'WhatsApp number is too long')
  .refine(
    (val) => {
      const digits = val.replace(/\D/g, '');
      return digits.length >= 6 && digits.length <= 15;
    },
    'Enter a valid WhatsApp phone number',
  );

const optionalEmailSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine((val) => val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), 'Enter a valid email address');

const dobSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth')
  .refine((val) => calculateAgeFromDOB(val) !== null, 'Date of birth cannot be in the future');

const optionalImageSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith('data:image/')) {
        return (
          val.startsWith('data:image/jpeg;base64,') ||
          val.startsWith('data:image/png;base64,') ||
          val.startsWith('data:image/webp;base64,')
        ) && val.length <= 2_800_000;
      }
      if (val.startsWith('/') && !val.startsWith('//')) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    'Photo must be a valid JPEG, PNG, or WebP image under 2 MB',
  );

export const publicRegistrationSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  dateOfBirth: dobSchema,
  gender: z.enum(GENDER_OPTIONS),
  mobileNumber: indianPhoneSchema,
  whatsappCountryCode: z.string().trim().regex(/^\+\d{1,4}$/).optional().default('+91'),
  whatsappNumber: whatsappPhoneSchema,
  whatsappOptIn: z.boolean().optional().default(false),
  email: optionalEmailSchema,
  address: z.string().trim().min(5, 'Residential address is required').max(400),
  emergencyContactName: z.string().trim().min(2, 'Emergency contact name is required').max(100),
  emergencyContactNumber: indianPhoneSchema,
  profilePhotoUrl: optionalImageSchema,

  heightCm: z.coerce
    .number()
    .finite()
    .positive('Height must be greater than 0 cm')
    .min(50, 'Height must be at least 50 cm')
    .max(260, 'Height must be less than 260 cm'),
  weightKg: z.coerce
    .number()
    .finite()
    .positive('Weight must be greater than 0 kg')
    .min(20, 'Weight must be at least 20 kg')
    .max(300, 'Weight must be less than 300 kg'),
  fitnessGoal: z.enum(FITNESS_GOAL_OPTIONS),
  previousGymExperience: z.boolean(),
  experienceDuration: z.string().trim().max(80).optional().default(''),
  personalTrainerRequired: z.boolean(),
  preferredWorkoutTime: z.string().trim().min(1, 'Preferred workout time is required').max(60),
  medicalConditions: z.string().trim().max(400).optional().default(''),
  previousInjuries: z.string().trim().max(400).optional().default(''),

  preferredJoiningDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid joining date'),
  preferredPlanId: z.string().trim().min(1, 'Select a membership plan'),
  batch: z.enum(BATCH_OPTIONS),
  additionalNotes: z.string().trim().max(400).optional().default(''),

  privacyConsent: z.literal(true, {
    message: 'Privacy and data collection consent is required',
  }),
  termsAccepted: z.literal(true, {
    message: 'You must accept the gym terms and conditions',
  }),
  // Optional honeypot for spam protection
  website: z.string().optional().default(''),
});

export type PublicRegistrationInput = z.input<typeof publicRegistrationSchema>;

export const approveRegistrationSchema = z.object({
  planId: z.string().trim().min(1, 'Select a membership plan'),
  joiningDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid joining date required'),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid start date required'),
  membershipFee: z.coerce.number().finite().min(0, 'Fee cannot be negative'),
  discount: z.coerce.number().finite().min(0, 'Discount cannot be negative'),
  initialPayment: z.coerce.number().finite().min(0, 'Initial payment cannot be negative'),
  paymentMethod: z.enum(PAYMENT_METHOD_OPTIONS),
  transactionRef: z.string().trim().max(100).optional().default(''),
  assignedTrainer: z.string().trim().max(100).optional().default(''),
  adminNotes: z.string().trim().max(600).optional().default(''),
});

export const manualMemberSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  dateOfBirth: dobSchema,
  gender: z.enum(GENDER_OPTIONS),
  mobileNumber: indianPhoneSchema,
  whatsappCountryCode: z.string().trim().regex(/^\+\d{1,4}$/).optional().default('+91'),
  whatsappNumber: whatsappPhoneSchema,
  whatsappOptIn: z.boolean().optional().default(false),
  email: optionalEmailSchema,
  address: z.string().trim().min(5, 'Address is required').max(400),
  emergencyContactName: z.string().trim().min(2, 'Emergency contact name is required').max(100),
  emergencyContactNumber: indianPhoneSchema,
  profilePhotoUrl: optionalImageSchema,
  heightCm: z.coerce.number().finite().positive().min(50).max(260),
  weightKg: z.coerce.number().finite().positive().min(20).max(300),
  fitnessGoal: z.enum(FITNESS_GOAL_OPTIONS),
  previousGymExperience: z.boolean().default(false),
  experienceDuration: z.string().trim().max(80).optional().default(''),
  personalTrainerRequired: z.boolean().default(false),
  preferredWorkoutTime: z.string().trim().max(60).optional().default('06:00 AM'),
  medicalConditions: z.string().trim().max(400).optional().default(''),
  previousInjuries: z.string().trim().max(400).optional().default(''),
  assignedTrainer: z.string().trim().max(100).optional().default(''),
  batch: z.enum(BATCH_OPTIONS),
  joiningDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  planId: z.string().trim().min(1, 'Membership plan is required'),
  membershipFee: z.coerce.number().finite().min(0),
  discount: z.coerce.number().finite().min(0).default(0),
  amountPaid: z.coerce.number().finite().min(0).default(0),
  paymentMethod: z.enum(PAYMENT_METHOD_OPTIONS).default('Cash'),
  transactionRef: z.string().trim().max(100).optional().default(''),
  adminNotes: z.string().trim().max(600).optional().default(''),
});

export const membershipPlanSchema = z.object({
  name: z.string().trim().min(2, 'Plan name is required').max(80),
  durationMonths: z.coerce.number().int().min(1, 'Minimum 1 month').max(60, 'Maximum 60 months'),
  price: z.coerce.number().finite().min(0, 'Price cannot be negative'),
  description: z.string().trim().max(300).optional().default(''),
  personalTrainingIncluded: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const recordPaymentSchema = z.object({
  memberId: z.string().trim().min(1, 'Member is required'),
  membershipId: z.string().trim().min(1, 'Membership is required'),
  amount: z.coerce.number().finite().positive('Amount must be greater than zero'),
  paymentMethod: z.enum(PAYMENT_METHOD_OPTIONS),
  transactionRef: z.string().trim().max(100).optional().default(''),
  paymentDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().min(6).max(100),
});

export const renewMembershipSchema = z.object({
  planId: z.string().trim().min(1, 'Select a membership plan'),
  chosenStartDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  membershipFee: z.coerce.number().finite().min(0),
  discount: z.coerce.number().finite().min(0).default(0),
  initialPayment: z.coerce.number().finite().min(0).default(0),
  paymentMethod: z.enum(PAYMENT_METHOD_OPTIONS).default('UPI'),
  transactionRef: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
});

export const gymSettingsSchema = z.object({
  gymName: z.string().trim().min(2).max(80),
  tagline: z.string().trim().min(2).max(120),
  logoUrl: optionalImageSchema,
  address: z.string().trim().max(300),
  contactNumber: z.string().trim().max(20),
  whatsappNumber: z.string().trim().max(20),
  email: optionalEmailSchema,
  openingTime: z.string().trim().max(20),
  closingTime: z.string().trim().max(20),
  registrationTerms: z.string().trim().max(2000),
  privacyPolicy: z.string().trim().max(2000),
  receiptFooter: z.string().trim().max(300),
  receiptPrefix: z.string().trim().min(2).max(10).regex(/^[A-Z0-9]+$/),
  reminderTemplate: z.string().trim().min(10).max(1000),
  publicRegistrationUrl: z
    .string()
    .trim()
    .max(300)
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const parsed = new URL(val);
          return parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
          return false;
        }
      },
      'Enter a valid http:// or https:// registration URL',
    ),
});

export const whatsappSettingsSchema = z.object({
  messagingMode: z.enum(['manual', 'automatic']).optional(),
  automationEnabled: z.boolean(),
  welcomeEnabled: z.boolean(),
  feesReminderEnabled: z.boolean(),
  reminderOffsets: z
    .array(z.union([z.literal(-7), z.literal(-3), z.literal(-1), z.literal(0), z.literal(1), z.literal(3)]))
    .min(1, 'Select at least one reminder timing'),
  sendTimeHHMM: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter valid time in HH:MM (24-hour) format'),
  timezone: z.string().trim().min(2).max(60).default('Asia/Kolkata'),
  ownerContactNumber: z.string().trim().max(24),
});

export const whatsappManualLogSchema = z.object({
  memberId: z.string().trim().min(1, 'Member ID is required'),
  messageType: z.enum(['welcome', 'fees_reminder', 'renewal_reminder']),
  messagePreview: z.string().trim().min(1, 'Message text is required').max(4096),
});

export const whatsappTemplateUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Template name is required').max(80),
  body: z.string().trim().min(10, 'Template message text is required').max(2000),
  enabled: z.boolean(),
});

export const whatsappTestMessageSchema = z.object({
  recipientNumber: z.string().trim().min(6, 'Enter a valid test WhatsApp number'),
  countryCode: z.string().trim().regex(/^\+\d{1,4}$/).optional().default('+91'),
  templateId: z.string().trim().optional(),
  customMessage: z.string().trim().max(1500).optional(),
});

