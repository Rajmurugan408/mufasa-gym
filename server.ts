import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';

import JSZip from 'jszip';
import {
  buildDashboardSummary,
  buildMemberDetail,
  buildMemberDirectoryRows,
  getExpiryBuckets,
  getPublicSettings,
  isSupabaseServerConfigured,
  loadState,
  nextMemberCode,
  nextReceiptNumber,
  nextRegCode,
  recordAudit,
  withWriteLock,
} from './src/server/store.ts';
import {
  authenticateAdminCredentials,
  claimInitialAdmin,
  clearAuthCookie,
  destroySession,
  extractToken,
  hashPassword,
  needsInitialAdminSetup,
  requireAdmin,
  setAuthCookie,
  verifyBearerToken,
  verifyPassword,
  type AuthedRequest,
} from './src/server/auth.ts';
import { createClient } from '@supabase/supabase-js';
import { broadcastEvent, registerSseClient } from './src/server/events.ts';
import {
  addCalendarMonths,
  calculateAdultBMI,
  calculateAgeFromDOB,
  calculatePaymentBreakdown,
  getTodayIST,
  normalizeIndianMobile,
  resolveRenewalStartDate,
} from './src/lib/gymLogic.ts';
import {
  approveRegistrationSchema,
  gymSettingsSchema,
  manualMemberSchema,
  membershipPlanSchema,
  publicRegistrationSchema,
  recordPaymentSchema,
  renewMembershipSchema,
  whatsappManualLogSchema,
  whatsappSettingsSchema,
  whatsappTemplateUpdateSchema,
  whatsappTestMessageSchema,
} from './src/lib/validation.ts';
import {
  buildMetaTemplatePayload,
  normalizeWhatsAppE164,
  renderWhatsAppTemplate,
  SAMPLE_PREVIEW_VARIABLES,
  verifyMetaWebhookSignature,
} from './src/lib/whatsappLogic.ts';
import {
  discoverAuthorizedWabaAndPhone,
  encryptToken,
  exchangeEmbeddedSignupCode,
  fetchMetaTemplateStatus,
  fetchPhoneNumberDetails,
  getEffectiveWebhookVerifyToken,
  getWhatsAppPublicEnvStatus,
  resolveMetaCredentials,
  sendMetaTemplateMessage,
  sendMetaTextMessage,
  submitMetaMessageTemplate,
  subscribeWabaToApp,
} from './src/server/whatsappApi.ts';
import {
  buildManualRecipients,
  buildWhatsAppOverview,
  cancelPendingMembershipReminders,
  cancelPendingPaymentReminders,
  logManualWhatsAppConfirmation,
  processMetaWebhookPayload,
  processWhatsAppQueue,
  queueManualReminder,
  queueWelcomeMessageIfEligible,
  refreshConnectionHealth,
  syncEnvConnectionStatus,
  upsertConsentRecord,
} from './src/server/whatsappEngine.ts';

dotenv.config();

// Lightweight in-memory rate limiter for public and auth routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: () => void) => {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

function getClientErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Request failed.';
}

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );

  // Basic security headers (compatible with AI Studio iframe preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---------------------------------------------------------------------------
  // PUBLIC ROUTES (No admin auth required, strictly scoped data)
  // ---------------------------------------------------------------------------

  app.get('/api/health', async (_req, res) => {
    res.json({ ok: true, mode: isSupabaseServerConfigured() ? 'supabase' : 'server' });
  });

  app.get('/api/public/config', async (_req, res) => {
    const state = await loadState();
    const activePlans = state.membershipPlans
      .filter((p) => p.isActive)
      .sort((a, b) => a.durationMonths - b.durationMonths || a.price - b.price);
    res.json({
      settings: getPublicSettings(state),
      plans: activePlans,
    });
  });

  app.post(
    '/api/registrations/public',
    rateLimit('public-reg', 20, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      const parsed = publicRegistrationSchema.safeParse(req.body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        res.status(400).json({
          error: firstIssue?.message || 'Please check the highlighted form fields.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
        return;
      }

      const data = parsed.data;
      if (data.website && data.website.trim() !== '') {
        res.status(400).json({ error: 'Submission could not be verified.' });
        return;
      }

      const age = calculateAgeFromDOB(data.dateOfBirth);
      if (age === null) {
        res.status(400).json({ error: 'Please provide a valid date of birth.' });
        return;
      }
      const bmi = calculateAdultBMI(data.heightCm, data.weightKg, age);

      try {
        const created = await withWriteLock((state) => {
          const plan = state.membershipPlans.find(
            (p) => p.id === data.preferredPlanId && p.isActive,
          );
          if (!plan) {
            throw new Error('PLAN_NOT_FOUND');
          }

          const mobile = normalizeIndianMobile(data.mobileNumber);
          const duplicatePending = state.registrations.find(
            (r) => r.mobileNumber === mobile && r.status === 'Pending Approval',
          );
          if (duplicatePending) {
            throw new Error('DUPLICATE_PENDING');
          }

          const existingActiveMember = state.members.find(
            (m) => m.mobileNumber === mobile && !m.isArchived,
          );
          if (existingActiveMember) {
            throw new Error('DUPLICATE_MEMBER');
          }

          const now = new Date().toISOString();
          const registrationCode = nextRegCode(state);
          const waCountryCode = data.whatsappCountryCode || '+91';
          const waE164 = normalizeWhatsAppE164(data.whatsappNumber, waCountryCode);
          if (!waE164) {
            throw new Error('INVALID_WHATSAPP');
          }
          const waLegacy = waCountryCode === '+91' ? normalizeIndianMobile(data.whatsappNumber) : waE164;
          const whatsappOptIn = Boolean(data.whatsappOptIn);

          const registration = {
            id: crypto.randomUUID(),
            registrationCode,
            fullName: data.fullName,
            dateOfBirth: data.dateOfBirth,
            age,
            gender: data.gender,
            mobileNumber: mobile,
            whatsappNumber: waLegacy,
            whatsappCountryCode: waCountryCode,
            whatsappNumberE164: waE164,
            whatsappOptIn,
            whatsappConsentAt: whatsappOptIn ? now : null,
            whatsappOptedOut: false,
            whatsappOptedOutAt: null,
            email: data.email || '',
            address: data.address,
            emergencyContactName: data.emergencyContactName,
            emergencyContactNumber: normalizeIndianMobile(data.emergencyContactNumber),
            profilePhotoUrl: data.profilePhotoUrl || '',
            heightCm: data.heightCm,
            weightKg: data.weightKg,
            bmi,
            fitnessGoal: data.fitnessGoal,
            previousGymExperience: data.previousGymExperience,
            experienceDuration: data.experienceDuration || '',
            personalTrainerRequired: data.personalTrainerRequired,
            preferredWorkoutTime: data.preferredWorkoutTime,
            medicalConditions: data.medicalConditions || '',
            previousInjuries: data.previousInjuries || '',
            preferredJoiningDate: data.preferredJoiningDate,
            preferredPlanId: plan.id,
            preferredPlanName: plan.name,
            batch: data.batch,
            additionalNotes: data.additionalNotes || '',
            privacyConsent: true,
            termsAccepted: true,
            status: 'Pending Approval' as const,
            rejectionReason: '',
            approvedMemberId: null,
            submittedAt: now,
            updatedAt: now,
          };

          state.registrations.unshift(registration);
          upsertConsentRecord(state, {
            registrationId: registration.id,
            fullName: registration.fullName,
            whatsappNumberE164: waE164,
            countryCode: waCountryCode,
            consentStatus: whatsappOptIn,
            source: 'registration',
          });
          state.notifications.unshift({
            id: crypto.randomUUID(),
            type: 'registration',
            title: 'New Customer Registration',
            message: `${registration.fullName} submitted registration ${registrationCode}.`,
            referenceId: registration.id,
            isRead: false,
            createdAt: now,
          });
          if (state.notifications.length > 100) state.notifications.length = 100;

          return {
            registrationCode: registration.registrationCode,
            submittedAt: registration.submittedAt,
            fullName: registration.fullName,
            preferredPlanName: registration.preferredPlanName,
          };
        });

        broadcastEvent('registration.created', {
          registrationCode: created.registrationCode,
        });

        res.status(201).json(created);
      } catch (err) {
        const msg = getClientErrorMessage(err);
        if (msg === 'INVALID_WHATSAPP') {
          res.status(400).json({ error: 'Please enter a valid WhatsApp phone number with country code.' });
          return;
        }
        if (msg === 'PLAN_NOT_FOUND') {
          res.status(400).json({ error: 'Selected membership plan is no longer active.' });
          return;
        }
        if (msg === 'DUPLICATE_PENDING') {
          res.status(409).json({
            error:
              'A registration with this mobile number is already pending approval. Please contact the gym reception.',
          });
          return;
        }
        if (msg === 'DUPLICATE_MEMBER') {
          res.status(409).json({
            error:
              'This mobile number is already registered as an active member. Please contact reception to renew.',
          });
          return;
        }
        res.status(500).json({ error: 'Unable to save registration. Please try again.' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // AUTH ROUTES
  // ---------------------------------------------------------------------------

  app.get('/api/auth/status', async (_req, res) => {
    const state = await loadState();
    const supabaseConfigured = isSupabaseServerConfigured();
    const needsSetup = await needsInitialAdminSetup();
    res.json({
      mode: supabaseConfigured ? 'supabase' : 'server',
      needsSetup,
      configured: !needsSetup,
      supabaseConfigured,
      gymName: state.settings.gymName,
    });
  });

  app.post(
    '/api/auth/setup',
    rateLimit('auth-setup', 10, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const fullName = String(req.body?.fullName || '').trim();
      const password = String(req.body?.password || '');

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }
      try {
        const result = await claimInitialAdmin(email, fullName || 'Gym Owner', password);
        setAuthCookie(res, result.token);
        res.status(201).json(result);
      } catch (err) {
        res.status(409).json({ error: getClientErrorMessage(err) });
      }
    },
  );

  app.post(
    '/api/auth/login',
    rateLimit('auth-login', 20, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const result = await authenticateAdminCredentials(email, password);
      if (!result) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      setAuthCookie(res, result.token);
      res.json(result);
    },
  );

  app.post('/api/auth/logout', async (req: AuthedRequest, res: Response) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAdmin, async (req: AuthedRequest, res: Response) => {
    res.json({ admin: req.admin });
  });

  app.post('/api/auth/change-password', requireAdmin, async (req: AuthedRequest, res: Response) => {
    if (isSupabaseServerConfigured()) {
      res.status(400).json({
        error: 'Password updates in Supabase mode are handled through Supabase Authentication.',
      });
      return;
    }
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    try {
      await withWriteLock((state) => {
        const cred = state.adminCredentials.find((a) => a.id === req.admin?.id);
        if (!cred) {
          throw new Error('ENV_MANAGED');
        }
        if (!verifyPassword(currentPassword, cred.passwordSalt, cred.passwordHash)) {
          throw new Error('WRONG_PASSWORD');
        }
        const { salt, hash } = hashPassword(newPassword);
        cred.passwordSalt = salt;
        cred.passwordHash = hash;
        cred.updatedAt = new Date().toISOString();
        recordAudit(state, cred.email, 'CHANGE_PASSWORD', 'admin', cred.id, 'Updated admin password');
      });
      res.json({ ok: true });
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'ENV_MANAGED') {
        res.status(400).json({
          error: 'Password is managed by the ADMIN_PASSWORD environment variable.',
        });
        return;
      }
      if (msg === 'WRONG_PASSWORD') {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      res.status(500).json({ error: 'Could not update password.' });
    }
  });

  // ---------------------------------------------------------------------------
  // SUPABASE PASSWORD RESET FLOWS (public, no admin auth required)
  // ---------------------------------------------------------------------------

  app.post(
    '/api/auth/forgot-password',
    rateLimit('auth-forgot', 5, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      if (!isSupabaseServerConfigured()) {
        res.status(400).json({
          error: 'Password reset is only available when Supabase Authentication is configured.',
        });
        return;
      }

      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }

      try {
        const supabase = createClient(
          process.env.SUPABASE_URL!,
          process.env.SUPABASE_SERVICE_ROLE_KEY!,
        );

        // Recovery redirect URL precedence:
        //   1. RECOVERY_REDIRECT_URL (explicit override)
        //   2. APP_URL
        //   3. Hardcoded production domain
        const redirectTo =
          (process.env.RECOVERY_REDIRECT_URL || '').trim() ||
          (process.env.APP_URL || '').trim() ||
          'https://mufasa-gym.vercel.app/reset-password';

        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo,
        });

        if (error) {
          console.error('Supabase resetPasswordForEmail error:', error.message);
          res.status(500).json({ error: 'Unable to send recovery email. Please try again.' });
          return;
        }

        // Always return success to avoid email enumeration.
        res.json({ ok: true, message: 'If that email is registered, a recovery link has been sent.' });
      } catch (err) {
        console.error('forgot-password error:', err);
        res.status(500).json({ error: 'Unable to send recovery email. Please try again.' });
      }
    },
  );

  app.post(
    '/api/auth/reset-password',
    rateLimit('auth-reset', 10, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      if (!isSupabaseServerConfigured()) {
        res.status(400).json({
          error: 'Password reset is only available when Supabase Authentication is configured.',
        });
        return;
      }

      const { token, newPassword, confirmPassword } = req.body || {};
      if (!token || typeof token !== 'string') {
        res.status(400).json({ error: 'A reset token is required.' });
        return;
      }
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'Passwords do not match.' });
        return;
      }

      try {
        const supabase = createClient(
          process.env.SUPABASE_URL!,
          process.env.SUPABASE_SERVICE_ROLE_KEY!,
        );

        // Validate the recovery token. The client sends the bare access_token from the
        // recovery session (read from ?token= or the #_=... fragment). Use getUser to
        // verify it instead of verifyOtp (which needs a phone for mobile OTP).

        // Reject obviously-malformed input before it reaches getUser. Supabase access
        // tokens are JWT-like strings; very short or non-string values are not real tokens.
        if (typeof token !== 'string' || token.length < 20) {
          res.status(400).json({ error: 'This recovery link is invalid or has already been used.' });
          return;
        }

        const { data: tokenData, error: tokenError } = await supabase.auth.getUser(token);

        if (tokenError || !tokenData?.user) {
          // Distinguish invalid/expired tokens from other errors for the UI.
          let message = 'Invalid or expired recovery link.';
          if (tokenError?.code === 'otp_expired') {
            message = 'This recovery link has expired. Request a new one.';
          } else if (tokenError?.code === 'invalid_grant' || tokenError?.code === 'invalid_token') {
            message = 'This recovery link is invalid or has already been used.';
          }
          res.status(400).json({ error: message });
          return;
        }

        // Update the password using the verified recovery session.
        const { error: updateError } = await supabase.auth.updateUser({
          password: newPassword,
        });

        if (updateError) {
          console.error('Supabase updateUser error:', updateError.message);
          res.status(500).json({ error: 'Could not update the password. Please try again.' });
          return;
        }

        res.json({ ok: true, message: 'Password updated successfully.' });
      } catch (err) {
        console.error('reset-password error:', err);
        res.status(500).json({ error: 'Could not update the password. Please try again.' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PROTECTED REALTIME STREAM (SSE)
  // ---------------------------------------------------------------------------
  app.get('/api/events', async (req: Request, res: Response) => {
    const token = extractToken(req);
    const admin = await verifyBearerToken(token);
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    registerSseClient(res);
  });

  // ---------------------------------------------------------------------------
  // PROTECTED ADMIN ROUTES
  // ---------------------------------------------------------------------------

  app.get('/api/admin/dashboard', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json(buildDashboardSummary(state));
  });

  app.get('/api/admin/notifications', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({ notifications: state.notifications.slice(0, 40) });
  });

  app.post('/api/admin/notifications/read-all', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    await withWriteLock((state) => {
      for (const n of state.notifications) n.isRead = true;
    });
    res.json({ ok: true });
  });

  // --- REGISTRATIONS ---
  app.get('/api/admin/registrations', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({
      registrations: [...state.registrations].sort((a, b) =>
        b.submittedAt.localeCompare(a.submittedAt),
      ),
    });
  });

  app.patch('/api/admin/registrations/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    try {
      const updated = await withWriteLock((state) => {
        const reg = state.registrations.find((r) => r.id === id);
        if (!reg) throw new Error('NOT_FOUND');
        if (typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2) {
          reg.fullName = req.body.fullName.trim();
        }
        if (typeof req.body?.address === 'string' && req.body.address.trim().length >= 5) {
          reg.address = req.body.address.trim();
        }
        if (typeof req.body?.email === 'string') {
          reg.email = req.body.email.trim();
        }
        if (typeof req.body?.additionalNotes === 'string') {
          reg.additionalNotes = req.body.additionalNotes.trim();
        }
        reg.updatedAt = new Date().toISOString();
        recordAudit(
          state,
          req.admin?.email || 'admin',
          'EDIT_REGISTRATION',
          'registration',
          reg.id,
          `Edited registration ${reg.registrationCode}`,
        );
        return reg;
      });
      broadcastEvent('registration.updated', { id: updated.id });
      res.json({ registration: updated });
    } catch {
      res.status(404).json({ error: 'Registration not found.' });
    }
  });

  app.post('/api/admin/registrations/:id/approve', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const parsed = approveRegistrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid approval data.' });
      return;
    }
    const input = parsed.data;
    try {
      const result = await withWriteLock((state) => {
        const reg = state.registrations.find((r) => r.id === id);
        if (!reg) throw new Error('REG_NOT_FOUND');
        if (reg.status !== 'Pending Approval') throw new Error('ALREADY_PROCESSED');

        const plan = state.membershipPlans.find((p) => p.id === input.planId);
        if (!plan) throw new Error('PLAN_NOT_FOUND');

        const existingMobile = state.members.find((m) => m.mobileNumber === reg.mobileNumber && !m.isArchived);
        if (existingMobile) throw new Error('MOBILE_EXISTS');

        const now = new Date().toISOString();
        const memberCode = nextMemberCode(state);
        const expiryDate = addCalendarMonths(input.startDate, plan.durationMonths);
        const breakdown = calculatePaymentBreakdown(input.membershipFee, input.discount, input.initialPayment);

        const memberId = crypto.randomUUID();
        const member = {
          id: memberId,
          memberCode,
          registrationId: reg.id,
          fullName: reg.fullName,
          dateOfBirth: reg.dateOfBirth,
          age: reg.age,
          gender: reg.gender,
          mobileNumber: reg.mobileNumber,
          whatsappNumber: reg.whatsappNumber,
          whatsappCountryCode: reg.whatsappCountryCode || '+91',
          whatsappNumberE164:
            reg.whatsappNumberE164 ||
            normalizeWhatsAppE164(reg.whatsappNumber, reg.whatsappCountryCode || '+91') ||
            undefined,
          whatsappOptIn: Boolean(reg.whatsappOptIn),
          whatsappConsentAt: reg.whatsappConsentAt ?? null,
          whatsappOptedOut: Boolean(reg.whatsappOptedOut),
          whatsappOptedOutAt: reg.whatsappOptedOutAt ?? null,
          email: reg.email,
          address: reg.address,
          emergencyContactName: reg.emergencyContactName,
          emergencyContactNumber: reg.emergencyContactNumber,
          profilePhotoUrl: reg.profilePhotoUrl,
          heightCm: reg.heightCm,
          weightKg: reg.weightKg,
          bmi: reg.bmi,
          fitnessGoal: reg.fitnessGoal,
          previousGymExperience: reg.previousGymExperience,
          experienceDuration: reg.experienceDuration,
          personalTrainerRequired: reg.personalTrainerRequired,
          preferredWorkoutTime: reg.preferredWorkoutTime,
          medicalConditions: reg.medicalConditions,
          previousInjuries: reg.previousInjuries,
          assignedTrainer: input.assignedTrainer || '',
          joiningDate: input.joiningDate,
          batch: reg.batch,
          adminNotes: input.adminNotes || '',
          isArchived: false,
          createdAt: now,
          updatedAt: now,
        };
        state.members.unshift(member);

        const membershipId = crypto.randomUUID();
        const membership = {
          id: membershipId,
          memberId,
          planId: plan.id,
          planName: plan.name,
          durationMonths: plan.durationMonths,
          startDate: input.startDate,
          expiryDate,
          basePrice: input.membershipFee,
          discount: input.discount,
          finalAmount: breakdown.finalAmount,
          status: 'Active' as const,
          createdAt: now,
          updatedAt: now,
        };
        state.memberships.unshift(membership);

        let payment = null;
        if (input.initialPayment > 0) {
          payment = {
            id: crypto.randomUUID(),
            receiptNumber: nextReceiptNumber(state),
            memberId,
            memberCode,
            memberName: member.fullName,
            membershipId,
            amount: input.initialPayment,
            paymentMethod: input.paymentMethod,
            transactionRef: input.transactionRef || '',
            paymentDate: input.joiningDate,
            notes: `Initial payment (${plan.name})`,
            idempotencyKey: `approve-${reg.id}`,
            createdBy: req.admin?.email || 'admin',
            createdAt: now,
          };
          state.payments.unshift(payment);
        }

        state.fitnessProgress.push({
          id: crypto.randomUUID(),
          memberId,
          recordedDate: input.joiningDate,
          weightKg: reg.weightKg,
          heightCm: reg.heightCm,
          bmi: reg.bmi,
          notes: 'Initial registration measurement',
          createdAt: now,
        });

        reg.status = 'Approved';
        reg.approvedMemberId = memberId;
        reg.updatedAt = now;

        if (member.whatsappNumberE164) {
          upsertConsentRecord(state, {
            memberId,
            registrationId: reg.id,
            fullName: member.fullName,
            whatsappNumberE164: member.whatsappNumberE164,
            countryCode: member.whatsappCountryCode || '+91',
            consentStatus: Boolean(reg.whatsappOptIn),
            optedOut: Boolean(reg.whatsappOptedOut),
            source: 'registration',
          });
        }

        const welcomeResult = queueWelcomeMessageIfEligible(state, {
          member,
          membership,
          amountPaid: input.initialPayment,
          pendingBalance: breakdown.balance,
          registrationStatus: 'Approved',
        });

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'APPROVE_REGISTRATION',
          'member',
          memberId,
          `Approved ${reg.registrationCode} → ${memberCode} (${plan.name})`,
        );

        return { member, membership, payment, whatsappWelcome: welcomeResult };
      });

      // Attempt immediate dispatch of queued welcome message if real Meta API is configured
      if (result.whatsappWelcome?.queued && result.whatsappWelcome.queueItem) {
        const qId = result.whatsappWelcome.queueItem.id;
        void withWriteLock((state) => processWhatsAppQueue(state, { onlyQueueIds: [qId] })).then(
          () => broadcastEvent('whatsapp.updated', { queueId: qId }),
          () => {},
        );
      }

      broadcastEvent('registration.updated', { id });
      broadcastEvent('member.created', { id: result.member.id });
      if (result.payment) broadcastEvent('payment.created', { id: result.payment.id });

      res.status(201).json(result);
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'REG_NOT_FOUND') return void res.status(404).json({ error: 'Registration not found.' });
      if (msg === 'ALREADY_PROCESSED') return void res.status(409).json({ error: 'Registration already processed.' });
      if (msg === 'PLAN_NOT_FOUND') return void res.status(400).json({ error: 'Selected plan not found.' });
      if (msg === 'MOBILE_EXISTS') return void res.status(409).json({ error: 'A member with this mobile number already exists.' });
      res.status(500).json({ error: 'Failed to approve registration.' });
    }
  });

  app.post('/api/admin/registrations/:id/reject', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'Please provide a rejection reason.' });
      return;
    }
    try {
      const updated = await withWriteLock((state) => {
        const reg = state.registrations.find((r) => r.id === id);
        if (!reg) throw new Error('NOT_FOUND');
        if (reg.status !== 'Pending Approval') throw new Error('ALREADY_PROCESSED');
        reg.status = 'Rejected';
        reg.rejectionReason = reason;
        reg.updatedAt = new Date().toISOString();
        recordAudit(
          state,
          req.admin?.email || 'admin',
          'REJECT_REGISTRATION',
          'registration',
          reg.id,
          `Rejected ${reg.registrationCode}: ${reason}`,
        );
        return reg;
      });
      broadcastEvent('registration.updated', { id: updated.id });
      res.json({ registration: updated });
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'NOT_FOUND') return void res.status(404).json({ error: 'Registration not found.' });
      res.status(409).json({ error: 'Registration already processed.' });
    }
  });

  // --- MEMBERS ---
  app.get('/api/admin/members', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = await loadState();
    const all = buildMemberDirectoryRows(state);
    const page = Number(req.query.page);
    const rawSize = Number(req.query.pageSize);
    if (Number.isFinite(page) && page > 0) {
      const pageSize = Number.isFinite(rawSize) && rawSize > 0 ? Math.min(200, Math.floor(rawSize)) : 50;
      const start = (Math.floor(page) - 1) * pageSize;
      res.json({
        members: all.slice(start, start + pageSize),
        total: all.length,
        page: Math.floor(page),
        pageSize,
      });
      return;
    }
    res.json({ members: all });
  });

  app.get('/api/admin/members/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = await loadState();
    const detail = buildMemberDetail(state, String(req.params.id));
    if (!detail) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    res.json(detail);
  });

  app.post('/api/admin/members', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = manualMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid member details.' });
      return;
    }
    const data = parsed.data;
    const age = calculateAgeFromDOB(data.dateOfBirth);
    if (age === null) {
      res.status(400).json({ error: 'Valid date of birth is required.' });
      return;
    }
    const bmi = calculateAdultBMI(data.heightCm, data.weightKg, age);

    try {
      const result = await withWriteLock((state) => {
        const plan = state.membershipPlans.find((p) => p.id === data.planId);
        if (!plan) throw new Error('PLAN_NOT_FOUND');

        const mobile = normalizeIndianMobile(data.mobileNumber);
        if (state.members.some((m) => m.mobileNumber === mobile && !m.isArchived)) {
          throw new Error('MOBILE_EXISTS');
        }

        const now = new Date().toISOString();
        const memberId = crypto.randomUUID();
        const memberCode = nextMemberCode(state);
        const expiryDate = addCalendarMonths(data.startDate, plan.durationMonths);
        const breakdown = calculatePaymentBreakdown(data.membershipFee, data.discount, data.amountPaid);

        const waCountryCode = data.whatsappCountryCode || '+91';
        const waE164 = normalizeWhatsAppE164(data.whatsappNumber, waCountryCode);
        if (!waE164) throw new Error('INVALID_WHATSAPP');
        const whatsappOptIn = Boolean(data.whatsappOptIn);

        const member = {
          id: memberId,
          memberCode,
          registrationId: null,
          fullName: data.fullName,
          dateOfBirth: data.dateOfBirth,
          age,
          gender: data.gender,
          mobileNumber: mobile,
          whatsappNumber: waCountryCode === '+91' ? normalizeIndianMobile(data.whatsappNumber) : waE164,
          whatsappCountryCode: waCountryCode,
          whatsappNumberE164: waE164,
          whatsappOptIn,
          whatsappConsentAt: whatsappOptIn ? now : null,
          whatsappOptedOut: false,
          whatsappOptedOutAt: null,
          email: data.email || '',
          address: data.address,
          emergencyContactName: data.emergencyContactName,
          emergencyContactNumber: normalizeIndianMobile(data.emergencyContactNumber),
          profilePhotoUrl: data.profilePhotoUrl || '',
          heightCm: data.heightCm,
          weightKg: data.weightKg,
          bmi,
          fitnessGoal: data.fitnessGoal,
          previousGymExperience: data.previousGymExperience,
          experienceDuration: data.experienceDuration || '',
          personalTrainerRequired: data.personalTrainerRequired,
          preferredWorkoutTime: data.preferredWorkoutTime || '06:00 AM',
          medicalConditions: data.medicalConditions || '',
          previousInjuries: data.previousInjuries || '',
          assignedTrainer: data.assignedTrainer || '',
          joiningDate: data.joiningDate,
          batch: data.batch,
          adminNotes: data.adminNotes || '',
          isArchived: false,
          createdAt: now,
          updatedAt: now,
        };
        state.members.unshift(member);

        const membershipId = crypto.randomUUID();
        const membership = {
          id: membershipId,
          memberId,
          planId: plan.id,
          planName: plan.name,
          durationMonths: plan.durationMonths,
          startDate: data.startDate,
          expiryDate,
          basePrice: data.membershipFee,
          discount: data.discount,
          finalAmount: breakdown.finalAmount,
          status: 'Active' as const,
          createdAt: now,
          updatedAt: now,
        };
        state.memberships.unshift(membership);

        let payment = null;
        if (data.amountPaid > 0) {
          payment = {
            id: crypto.randomUUID(),
            receiptNumber: nextReceiptNumber(state),
            memberId,
            memberCode,
            memberName: member.fullName,
            membershipId,
            amount: data.amountPaid,
            paymentMethod: data.paymentMethod,
            transactionRef: data.transactionRef || '',
            paymentDate: data.joiningDate,
            notes: `Joining payment (${plan.name})`,
            idempotencyKey: `manual-${memberId}`,
            createdBy: req.admin?.email || 'admin',
            createdAt: now,
          };
          state.payments.unshift(payment);
        }

        state.fitnessProgress.push({
          id: crypto.randomUUID(),
          memberId,
          recordedDate: data.joiningDate,
          weightKg: data.weightKg,
          heightCm: data.heightCm,
          bmi,
          notes: 'Initial measurement',
          createdAt: now,
        });

        upsertConsentRecord(state, {
          memberId,
          fullName: member.fullName,
          whatsappNumberE164: waE164,
          countryCode: waCountryCode,
          consentStatus: whatsappOptIn,
          source: 'admin',
        });

        const welcomeResult = queueWelcomeMessageIfEligible(state, {
          member,
          membership,
          amountPaid: data.amountPaid,
          pendingBalance: breakdown.balance,
          registrationStatus: 'Manual',
        });

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'ADD_MEMBER',
          'member',
          memberId,
          `Added member ${memberCode} (${member.fullName})`,
        );

        return { member, membership, payment, whatsappWelcome: welcomeResult };
      });

      if (result.whatsappWelcome?.queued && result.whatsappWelcome.queueItem) {
        const qId = result.whatsappWelcome.queueItem.id;
        void withWriteLock((state) => processWhatsAppQueue(state, { onlyQueueIds: [qId] })).then(
          () => broadcastEvent('whatsapp.updated', { queueId: qId }),
          () => {},
        );
      }

      broadcastEvent('member.created', { id: result.member.id });
      if (result.payment) broadcastEvent('payment.created', { id: result.payment.id });
      res.status(201).json(result);
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'INVALID_WHATSAPP') return void res.status(400).json({ error: 'Invalid WhatsApp phone number.' });
      if (msg === 'PLAN_NOT_FOUND') return void res.status(400).json({ error: 'Selected plan not found.' });
      if (msg === 'MOBILE_EXISTS') return void res.status(409).json({ error: 'A member with this mobile number already exists.' });
      res.status(500).json({ error: 'Failed to add member.' });
    }
  });

  app.post('/api/admin/members/import', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'No rows provided for import.' });
      return;
    }
    const result = await withWriteLock((state) => {
      let imported = 0;
      const skipped: string[] = [];
      const defaultPlan = state.membershipPlans.find((p) => p.isActive) || state.membershipPlans[0];
      const today = getTodayIST();

      for (const raw of rows) {
        const mobile = normalizeIndianMobile(String(raw.mobileNumber || ''));
        if (!/^[6-9]\d{9}$/.test(mobile)) {
          skipped.push(`${raw.fullName || 'Row'}: invalid mobile`);
          continue;
        }
        if (state.members.some((m) => m.mobileNumber === mobile)) {
          skipped.push(`${raw.fullName || mobile}: duplicate mobile`);
          continue;
        }
        const fullName = String(raw.fullName || '').trim();
        if (fullName.length < 2) {
          skipped.push(`${mobile}: missing name`);
          continue;
        }
        const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.dateOfBirth || ''))
          ? String(raw.dateOfBirth)
          : '1995-01-01';
        const age = calculateAgeFromDOB(dob) ?? 25;
        const heightCm = Number(raw.heightCm) > 50 ? Number(raw.heightCm) : 170;
        const weightKg = Number(raw.weightKg) > 20 ? Number(raw.weightKg) : 70;
        const planNameInput = String(raw.planName || '').toLowerCase();
        const plan =
          state.membershipPlans.find((p) => p.name.toLowerCase() === planNameInput) || defaultPlan;
        const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.joiningDate || ''))
          ? String(raw.joiningDate)
          : today;
        const now = new Date().toISOString();
        const memberId = crypto.randomUUID();
        const memberCode = nextMemberCode(state);

        state.members.unshift({
          id: memberId,
          memberCode,
          registrationId: null,
          fullName,
          dateOfBirth: dob,
          age,
          gender: raw.gender === 'Female' || raw.gender === 'Other' ? raw.gender : 'Male',
          mobileNumber: mobile,
          whatsappNumber: normalizeIndianMobile(String(raw.whatsappNumber || mobile)),
          email: String(raw.email || '').trim(),
          address: String(raw.address || 'Not specified').trim(),
          emergencyContactName: String(raw.emergencyContactName || 'Family').trim(),
          emergencyContactNumber: normalizeIndianMobile(String(raw.emergencyContactNumber || mobile)),
          profilePhotoUrl: '',
          heightCm,
          weightKg,
          bmi: calculateAdultBMI(heightCm, weightKg, age),
          fitnessGoal: 'General Fitness',
          previousGymExperience: false,
          experienceDuration: '',
          personalTrainerRequired: false,
          preferredWorkoutTime: '06:00 AM',
          medicalConditions: '',
          previousInjuries: '',
          assignedTrainer: '',
          joiningDate,
          batch: raw.batch === 'Evening' ? 'Evening' : raw.batch === 'Flexible' ? 'Flexible' : 'Morning',
          adminNotes: 'Imported from Excel',
          isArchived: false,
          createdAt: now,
          updatedAt: now,
        });

        if (plan) {
          const membershipId = crypto.randomUUID();
          const expiryDate = addCalendarMonths(joiningDate, plan.durationMonths);
          state.memberships.unshift({
            id: membershipId,
            memberId,
            planId: plan.id,
            planName: plan.name,
            durationMonths: plan.durationMonths,
            startDate: joiningDate,
            expiryDate,
            basePrice: plan.price,
            discount: 0,
            finalAmount: plan.price,
            status: 'Active',
            createdAt: now,
            updatedAt: now,
          });
          const paid = Number(raw.amountPaid) || 0;
          if (paid > 0) {
            state.payments.unshift({
              id: crypto.randomUUID(),
              receiptNumber: nextReceiptNumber(state),
              memberId,
              memberCode,
              memberName: fullName,
              membershipId,
              amount: paid,
              paymentMethod: raw.paymentMethod === 'Cash' ? 'Cash' : 'UPI',
              transactionRef: 'IMPORT',
              paymentDate: joiningDate,
              notes: 'Imported initial payment',
              idempotencyKey: `import-${memberId}`,
              createdBy: req.admin?.email || 'admin',
              createdAt: now,
            });
          }
        }
        imported += 1;
      }

      recordAudit(
        state,
        req.admin?.email || 'admin',
        'IMPORT_MEMBERS',
        'member',
        'batch',
        `Imported ${imported} members (${skipped.length} skipped)`,
      );
      return { imported, skipped };
    });

    broadcastEvent('member.updated', { imported: result.imported });
    res.json(result);
  });

  app.patch('/api/admin/members/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    try {
      const updated = await withWriteLock((state) => {
        const member = state.members.find((m) => m.id === id);
        if (!member) throw new Error('NOT_FOUND');

        const body = req.body || {};
        if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
          member.fullName = body.fullName.trim();
        }
        if (typeof body.mobileNumber === 'string') {
          const mob = normalizeIndianMobile(body.mobileNumber);
          if (/^[6-9]\d{9}$/.test(mob)) member.mobileNumber = mob;
        }
        if (typeof body.whatsappNumber === 'string') {
          const wa = normalizeIndianMobile(body.whatsappNumber);
          if (/^[6-9]\d{9}$/.test(wa)) member.whatsappNumber = wa;
        }
        if (typeof body.email === 'string') member.email = body.email.trim();
        if (typeof body.address === 'string') member.address = body.address.trim();
        if (typeof body.emergencyContactName === 'string') {
          member.emergencyContactName = body.emergencyContactName.trim();
        }
        if (typeof body.emergencyContactNumber === 'string') {
          const ec = normalizeIndianMobile(body.emergencyContactNumber);
          if (/^[6-9]\d{9}$/.test(ec)) member.emergencyContactNumber = ec;
        }
        if (typeof body.assignedTrainer === 'string') {
          member.assignedTrainer = body.assignedTrainer.trim();
        }
        if (typeof body.adminNotes === 'string') member.adminNotes = body.adminNotes.trim();
        if (body.batch === 'Morning' || body.batch === 'Evening' || body.batch === 'Flexible') {
          member.batch = body.batch;
        }
        if (Number(body.weightKg) > 20 && Number(body.weightKg) <= 300) {
          member.weightKg = Number(body.weightKg);
        }
        if (Number(body.heightCm) > 50 && Number(body.heightCm) <= 260) {
          member.heightCm = Number(body.heightCm);
        }
        member.bmi = calculateAdultBMI(member.heightCm, member.weightKg, member.age);
        member.updatedAt = new Date().toISOString();

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'EDIT_MEMBER',
          'member',
          member.id,
          `Updated profile for ${member.memberCode}`,
        );
        return member;
      });
      broadcastEvent('member.updated', { id: updated.id });
      res.json({ member: updated });
    } catch {
      res.status(404).json({ error: 'Member not found.' });
    }
  });

  app.post('/api/admin/members/:id/archive', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const archived = Boolean(req.body?.isArchived);
    try {
      const member = await withWriteLock((state) => {
        const m = state.members.find((x) => x.id === id);
        if (!m) throw new Error('NOT_FOUND');
        m.isArchived = archived;
        m.updatedAt = new Date().toISOString();
        if (archived) {
          cancelPendingMembershipReminders(state, m.id, 'Member was archived.');
        }
        recordAudit(
          state,
          req.admin?.email || 'admin',
          archived ? 'ARCHIVE_MEMBER' : 'RESTORE_MEMBER',
          'member',
          m.id,
          `${archived ? 'Archived' : 'Restored'} ${m.memberCode}`,
        );
        return m;
      });
      broadcastEvent('member.updated', { id: member.id });
      res.json({ member });
    } catch {
      res.status(404).json({ error: 'Member not found.' });
    }
  });

  app.post('/api/admin/members/:id/progress', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const weightKg = Number(req.body?.weightKg);
    const notes = String(req.body?.notes || '').trim();
    const recordedDate = String(req.body?.recordedDate || getTodayIST());
    if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 300) {
      res.status(400).json({ error: 'Enter a valid weight between 20 and 300 kg.' });
      return;
    }
    try {
      const entry = await withWriteLock((state) => {
        const member = state.members.find((m) => m.id === id);
        if (!member) throw new Error('NOT_FOUND');
        const heightCm = Number(req.body?.heightCm) || member.heightCm;
        const bmi = calculateAdultBMI(heightCm, weightKg, member.age);
        const item = {
          id: crypto.randomUUID(),
          memberId: member.id,
          recordedDate,
          weightKg,
          heightCm,
          bmi,
          notes,
          createdAt: new Date().toISOString(),
        };
        state.fitnessProgress.push(item);
        member.weightKg = weightKg;
        member.heightCm = heightCm;
        member.bmi = bmi;
        member.updatedAt = new Date().toISOString();
        return item;
      });
      res.status(201).json({ entry });
    } catch {
      res.status(404).json({ error: 'Member not found.' });
    }
  });

  app.post('/api/admin/members/:id/renew', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const parsed = renewMembershipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid renewal data.' });
      return;
    }
    const input = parsed.data;
    try {
      const result = await withWriteLock((state) => {
        const member = state.members.find((m) => m.id === id);
        if (!member) throw new Error('MEMBER_NOT_FOUND');
        const plan = state.membershipPlans.find((p) => p.id === input.planId);
        if (!plan) throw new Error('PLAN_NOT_FOUND');

        const existing = state.memberships
          .filter((ms) => ms.memberId === id)
          .sort((a, b) => b.expiryDate.localeCompare(a.expiryDate));
        const latest = existing[0] ?? null;

        const startDate = resolveRenewalStartDate(
          latest?.expiryDate ?? null,
          input.chosenStartDate,
          getTodayIST(),
        );
        const expiryDate = addCalendarMonths(startDate, plan.durationMonths);
        const breakdown = calculatePaymentBreakdown(input.membershipFee, input.discount, input.initialPayment);
        const now = new Date().toISOString();

        for (const ms of existing) {
          if (ms.status === 'Active') {
            ms.status = 'Superseded';
            ms.updatedAt = now;
          }
        }

        const membershipId = crypto.randomUUID();
        const membership = {
          id: membershipId,
          memberId: member.id,
          planId: plan.id,
          planName: plan.name,
          durationMonths: plan.durationMonths,
          startDate,
          expiryDate,
          basePrice: input.membershipFee,
          discount: input.discount,
          finalAmount: breakdown.finalAmount,
          status: 'Active' as const,
          createdAt: now,
          updatedAt: now,
        };
        state.memberships.unshift(membership);
        member.isArchived = false;
        member.updatedAt = now;

        let payment = null;
        if (input.initialPayment > 0) {
          payment = {
            id: crypto.randomUUID(),
            receiptNumber: nextReceiptNumber(state),
            memberId: member.id,
            memberCode: member.memberCode,
            memberName: member.fullName,
            membershipId,
            amount: input.initialPayment,
            paymentMethod: input.paymentMethod,
            transactionRef: input.transactionRef || '',
            paymentDate: getTodayIST(),
            notes: input.notes || `Membership renewal (${plan.name})`,
            idempotencyKey: `renew-${membershipId}`,
            createdBy: req.admin?.email || 'admin',
            createdAt: now,
          };
          state.payments.unshift(payment);
        }

        cancelPendingMembershipReminders(
          state,
          member.id,
          `Membership renewed on ${plan.name}.`,
        );

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'RENEW_MEMBERSHIP',
          'membership',
          membershipId,
          `Renewed ${member.memberCode} on ${plan.name} (${startDate} to ${expiryDate})`,
        );

        return { membership, payment };
      });
      broadcastEvent('member.updated', { id });
      if (result.payment) broadcastEvent('payment.created', { id: result.payment.id });
      res.status(201).json(result);
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'MEMBER_NOT_FOUND') return void res.status(404).json({ error: 'Member not found.' });
      res.status(400).json({ error: 'Selected plan not found.' });
    }
  });

  // --- MEMBERSHIP PLANS ---
  app.get('/api/admin/plans', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({
      plans: [...state.membershipPlans].sort((a, b) => a.durationMonths - b.durationMonths),
    });
  });

  app.post('/api/admin/plans', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = membershipPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid plan details.' });
      return;
    }
    try {
      const plan = await withWriteLock((state) => {
        if (state.membershipPlans.some((p) => p.name.toLowerCase() === parsed.data.name.toLowerCase())) {
          throw new Error('DUPLICATE');
        }
        const now = new Date().toISOString();
        const item = {
          id: crypto.randomUUID(),
          ...parsed.data,
          createdAt: now,
          updatedAt: now,
        };
        state.membershipPlans.push(item);
        recordAudit(state, req.admin?.email || 'admin', 'CREATE_PLAN', 'plan', item.id, `Created plan ${item.name}`);
        return item;
      });
      broadcastEvent('plan.updated', { id: plan.id });
      res.status(201).json({ plan });
    } catch {
      res.status(409).json({ error: 'A plan with that name already exists.' });
    }
  });

  app.patch('/api/admin/plans/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const parsed = membershipPlanSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid plan update.' });
      return;
    }
    try {
      const plan = await withWriteLock((state) => {
        const existing = state.membershipPlans.find((p) => p.id === id);
        if (!existing) throw new Error('NOT_FOUND');
        Object.assign(existing, parsed.data, { updatedAt: new Date().toISOString() });
        recordAudit(state, req.admin?.email || 'admin', 'UPDATE_PLAN', 'plan', existing.id, `Updated plan ${existing.name}`);
        return existing;
      });
      broadcastEvent('plan.updated', { id: plan.id });
      res.json({ plan });
    } catch {
      res.status(404).json({ error: 'Membership plan not found.' });
    }
  });

  // --- PAYMENTS ---
  app.get('/api/admin/payments', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    const today = getTodayIST();
    const currentMonth = today.slice(0, 7);
    const currentYear = today.slice(0, 4);

    const payments = [...state.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const dailyCollection = payments
      .filter((p) => p.paymentDate === today)
      .reduce((s, p) => s + p.amount, 0);
    const monthlyCollection = payments
      .filter((p) => p.paymentDate.startsWith(currentMonth))
      .reduce((s, p) => s + p.amount, 0);
    const yearlyCollection = payments
      .filter((p) => p.paymentDate.startsWith(currentYear))
      .reduce((s, p) => s + p.amount, 0);

    res.json({
      payments,
      summary: {
        dailyCollection,
        monthlyCollection,
        yearlyCollection,
      },
    });
  });

  app.post('/api/admin/payments', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = recordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment entry.' });
      return;
    }
    const input = parsed.data;
    try {
      const payment = await withWriteLock((state) => {
        const dup = state.payments.find((p) => p.idempotencyKey === input.idempotencyKey);
        if (dup) throw new Error('DUPLICATE_PAYMENT');

        const member = state.members.find((m) => m.id === input.memberId);
        if (!member) throw new Error('MEMBER_NOT_FOUND');
        const membership = state.memberships.find(
          (ms) => ms.id === input.membershipId && ms.memberId === member.id,
        );
        if (!membership) throw new Error('MEMBERSHIP_NOT_FOUND');

        const alreadyPaid = state.payments
          .filter((p) => p.membershipId === membership.id)
          .reduce((s, p) => s + p.amount, 0);
        const remaining = Math.max(0, Math.round((membership.finalAmount - alreadyPaid) * 100) / 100);
        if (input.amount > remaining + 0.01) {
          throw new Error(`OVERPAYMENT:${remaining}`);
        }

        const item = {
          id: crypto.randomUUID(),
          receiptNumber: nextReceiptNumber(state),
          memberId: member.id,
          memberCode: member.memberCode,
          memberName: member.fullName,
          membershipId: membership.id,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          transactionRef: input.transactionRef || '',
          paymentDate: input.paymentDate,
          notes: input.notes || `Payment for ${membership.planName}`,
          idempotencyKey: input.idempotencyKey,
          createdBy: req.admin?.email || 'admin',
          createdAt: new Date().toISOString(),
        };
        state.payments.unshift(item);

        const newTotalPaid = alreadyPaid + input.amount;
        if (newTotalPaid >= membership.finalAmount - 0.01) {
          cancelPendingPaymentReminders(
            state,
            member.id,
            membership.id,
            `Paid in full via receipt ${item.receiptNumber}.`,
          );
        }

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'RECORD_PAYMENT',
          'payment',
          item.id,
          `Recorded ₹${item.amount} (${item.receiptNumber}) from ${member.memberCode}`,
        );
        return item;
      });
      broadcastEvent('payment.created', { id: payment.id });
      res.status(201).json({ payment });
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'DUPLICATE_PAYMENT') return void res.status(409).json({ error: 'Duplicate payment submission prevented.' });
      if (msg === 'MEMBER_NOT_FOUND') return void res.status(404).json({ error: 'Member not found.' });
      if (msg === 'MEMBERSHIP_NOT_FOUND') return void res.status(404).json({ error: 'Membership not found.' });
      if (msg.startsWith('OVERPAYMENT:')) {
        return void res.status(400).json({ error: `Payment exceeds pending balance (₹${msg.split(':')[1]}).` });
      }
      res.status(500).json({ error: 'Could not record payment.' });
    }
  });

  // --- ATTENDANCE ---
  app.get('/api/admin/attendance', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = await loadState();
    const dateFilter = String(req.query.date || '');
    const records = dateFilter
      ? state.attendance.filter((a) => a.date === dateFilter)
      : state.attendance;
    const today = getTodayIST();
    res.json({
      records: [...records].sort((a, b) => b.checkInTime.localeCompare(a.checkInTime)),
      currentlyInside: state.attendance.filter((a) => a.checkOutTime === null),
      todayCount: state.attendance.filter((a) => a.date === today).length,
      today,
    });
  });

  app.post('/api/admin/attendance/check-in', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const memberId = String(req.body?.memberId || '');
    try {
      const record = await withWriteLock((state) => {
        const rows = buildMemberDirectoryRows(state);
        const member = rows.find((m) => m.id === memberId || m.memberCode === memberId);
        if (!member) throw new Error('MEMBER_NOT_FOUND');

        const active = state.attendance.find(
          (a) => a.memberId === member.id && a.checkOutTime === null,
        );
        if (active) throw new Error('ALREADY_CHECKED_IN');

        const now = new Date().toISOString();
        const item = {
          id: crypto.randomUUID(),
          memberId: member.id,
          memberCode: member.memberCode,
          memberName: member.fullName,
          date: getTodayIST(),
          checkInTime: now,
          checkOutTime: null,
          membershipStatusAtCheckIn: member.membershipStatus,
          createdAt: now,
        };
        state.attendance.unshift(item);
        return item;
      });
      broadcastEvent('attendance.updated', { id: record.id });
      res.status(201).json({ record });
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'MEMBER_NOT_FOUND') return void res.status(404).json({ error: 'Member not found.' });
      if (msg === 'ALREADY_CHECKED_IN') return void res.status(409).json({ error: 'Member is already checked in.' });
      res.status(500).json({ error: 'Failed to check in member.' });
    }
  });

  app.post('/api/admin/attendance/:id/check-out', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    try {
      const record = await withWriteLock((state) => {
        const item = state.attendance.find((a) => a.id === id);
        if (!item) throw new Error('NOT_FOUND');
        if (item.checkOutTime) throw new Error('ALREADY_OUT');
        item.checkOutTime = new Date().toISOString();
        return item;
      });
      broadcastEvent('attendance.updated', { id: record.id });
      res.json({ record });
    } catch {
      res.status(409).json({ error: 'Attendance entry is already checked out or missing.' });
    }
  });

  // --- EXPIRY & REMINDERS ---
  app.get('/api/admin/expiry', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({
      ...getExpiryBuckets(state),
      reminderTemplate: state.settings.reminderTemplate,
      gymName: state.settings.gymName,
    });
  });

  // --- REPORTS FULL SNAPSHOT ---
  app.get('/api/admin/reports/snapshot', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({
      members: buildMemberDirectoryRows(state),
      registrations: state.registrations,
      memberships: state.memberships,
      payments: state.payments,
      attendance: state.attendance,
      settings: state.settings,
      auditLogs: state.auditLogs.slice(0, 50),
    });
  });

  // --- SETTINGS ---
  app.get('/api/admin/settings', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({ settings: state.settings });
  });

  app.put('/api/admin/settings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = gymSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
      return;
    }
    const settings = await withWriteLock((state) => {
      state.settings = {
        ...state.settings,
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      };
      recordAudit(state, req.admin?.email || 'admin', 'UPDATE_SETTINGS', 'settings', 'default', 'Updated gym settings');
      return state.settings;
    });
    broadcastEvent('settings.updated', {});
    res.json({ settings });
  });

  // ===========================================================================
  // WHATSAPP BUSINESS AUTOMATION ROUTES
  // ===========================================================================

  // Public customer opt-out endpoint (rate limited, privacy preserving)
  app.post(
    '/api/whatsapp/opt-out',
    rateLimit('wa-optout', 15, 15 * 60 * 1000),
    async (req: Request, res: Response) => {
      const countryCode = String(req.body?.countryCode || '+91').trim();
      const rawPhone = String(req.body?.whatsappNumber || '').trim();
      const e164 = normalizeWhatsAppE164(rawPhone, countryCode);
      if (!e164) {
        res.status(400).json({ error: 'Enter a valid WhatsApp phone number.' });
        return;
      }
      await withWriteLock((state) => {
        upsertConsentRecord(state, {
          fullName: '',
          whatsappNumberE164: e164,
          countryCode,
          consentStatus: false,
          optedOut: true,
          optOutReason: 'Customer web opt-out request',
          source: 'webhook',
        });
        const nowIso = new Date().toISOString();
        for (const m of state.members) {
          if (m.whatsappNumberE164 === e164) {
            m.whatsappOptedOut = true;
            m.whatsappOptedOutAt = nowIso;
            cancelPendingMembershipReminders(state, m.id, 'Customer opted out.');
          }
        }
      });
      res.json({ ok: true, message: 'WhatsApp notifications have been disabled for this number.' });
    },
  );

  // Official Meta WhatsApp Webhook Verification (GET)
  app.get('/api/webhooks/whatsapp', async (req: Request, res: Response) => {
    const mode = String(req.query['hub.mode'] || '');
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');
    const state = await loadState();
    const { token: verifyToken } = getEffectiveWebhookVerifyToken(state.whatsappWebhookVerifyToken);

    if (
      mode === 'subscribe' &&
      token &&
      verifyToken &&
      token.length === verifyToken.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(verifyToken)) &&
      challenge
    ) {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).send('Forbidden');
  });

  // Official Meta WhatsApp Webhook Receiver (POST with HMAC-SHA256 verification)
  app.post('/api/webhooks/whatsapp', async (req: Request, res: Response) => {
    const appSecret = (process.env.META_APP_SECRET || '').trim();
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.headers['x-hub-signature-256'] as string | undefined;

    if (!appSecret || !rawBody || !verifyMetaWebhookSignature(rawBody, signature, appSecret)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const result = await withWriteLock((state) =>
      processMetaWebhookPayload(state, (req.body || {}) as Record<string, unknown>),
    );
    if (result.statusUpdates > 0 || result.consentUpdates > 0) {
      broadcastEvent('whatsapp.updated', result);
    }
    res.status(200).json({ ok: true, ...result });
  });

  // Protected Cron endpoint (Supabase Cron / Vercel Cron compatible)
  app.post('/api/cron/whatsapp', async (req: Request, res: Response) => {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (!cronSecret) {
      res.status(503).json({ error: 'CRON_SECRET is not configured on the server.' });
      return;
    }
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (
      !token ||
      token.length !== cronSecret.length ||
      !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(cronSecret))
    ) {
      res.status(401).json({ error: 'Unauthorized cron request.' });
      return;
    }
    const result = await withWriteLock((state) => processWhatsAppQueue(state));
    broadcastEvent('whatsapp.updated', result);
    res.json({ ok: true, ...result });
  });

  // Admin: Overview (stats, connection, env readiness, upcoming reminders, recent logs)
  app.get('/api/admin/whatsapp/overview', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json(buildWhatsAppOverview(state));
  });

  // Admin: Safe connection config (NEVER returns access tokens or app secrets)
  app.get('/api/admin/whatsapp/connection', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    syncEnvConnectionStatus(state);
    res.json({
      connection: state.whatsappConnection,
      envStatus: getWhatsAppPublicEnvStatus(state.whatsappWebhookVerifyToken, true),
    });
  });

  // Admin: Regenerate auto-generated webhook verify token (if env override is not set)
  app.post('/api/admin/whatsapp/webhook-token/regenerate', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const envOverride = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();
    if (envOverride && !envOverride.startsWith('MY_') && !envOverride.includes('your_')) {
      res.status(400).json({
        error: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN is managed by environment secrets. Update it in Settings → Secrets.',
      });
      return;
    }
    const envStatus = await withWriteLock((state) => {
      state.whatsappWebhookVerifyToken = crypto.randomBytes(24).toString('hex');
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'WHATSAPP_WEBHOOK_TOKEN_ROTATED',
        'whatsapp',
        'default',
        'Rotated webhook verify token',
      );
      return getWhatsAppPublicEnvStatus(state.whatsappWebhookVerifyToken, true);
    });
    res.json({ envStatus });
  });

  // Admin: Complete Meta Embedded Signup OAuth code exchange
  app.post('/api/admin/whatsapp/connect/exchange', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const code = String(req.body?.code || '').trim();
    const rawPhoneNumberId = String(req.body?.phoneNumberId || '').trim();
    const rawWabaId = String(req.body?.wabaId || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Missing authorization code from Meta Embedded Signup.' });
      return;
    }

    const tokenRes = await exchangeEmbeddedSignupCode(code);
    if (!tokenRes.ok || !tokenRes.data?.access_token) {
      res.status(tokenRes.status || 400).json({
        error: tokenRes.errorMessage || 'Failed to exchange Meta authorization code.',
      });
      return;
    }

    const accessToken = tokenRes.data.access_token;
    const expiresInSec = tokenRes.data.expires_in;
    let targetPhoneId = rawPhoneNumberId;
    let targetWabaId = rawWabaId;

    // Fallback: auto-discover WABA & Phone Number ID via Graph API if popup postMessage omitted them
    if (!targetPhoneId || !targetWabaId) {
      const discovered = await discoverAuthorizedWabaAndPhone(accessToken, targetWabaId);
      if (!targetWabaId) targetWabaId = discovered.wabaId;
      if (!targetPhoneId) targetPhoneId = discovered.phoneNumberId;
    }

    if (!targetPhoneId) {
      res.status(400).json({
        error:
          'Meta authorization succeeded, but no eligible WhatsApp Business phone number was found. Please finish phone number selection in Embedded Signup and try again.',
      });
      return;
    }

    const details = await fetchPhoneNumberDetails(targetPhoneId, accessToken);
    if (!details.ok || !details.data) {
      res.status(400).json({
        error: details.errorMessage || 'Unable to verify selected WhatsApp Business phone number.',
      });
      return;
    }

    // Best-effort subscribe the Meta App to WABA webhooks for delivery/read/STOP receipts
    let webhookWarning = '';
    if (targetWabaId) {
      const subRes = await subscribeWabaToApp(targetWabaId, accessToken);
      if (!subRes.ok) {
        webhookWarning =
          subRes.errorMessage || 'Could not auto-subscribe webhooks. Subscribe manually in Meta App Dashboard.';
      }
    }

    const connection = await withWriteLock((state) => {
      const now = new Date().toISOString();
      state.whatsappSecret = encryptToken('default', accessToken);
      state.whatsappConnection = {
        id: 'default',
        status: 'connected',
        businessName: details.data?.verified_name || state.settings.gymName || 'MUFSA GYM',
        displayPhoneNumber: details.data?.display_phone_number || '',
        phoneNumberId: targetPhoneId,
        wabaId: targetWabaId,
        verificationStatus: details.data?.code_verification_status || 'VERIFIED',
        qualityRating: details.data?.quality_rating || '',
        tokenExpiresAt: expiresInSec ? new Date(Date.now() + expiresInSec * 1000).toISOString() : null,
        lastHealthCheckAt: now,
        lastError: webhookWarning,
        credentialSource: 'embedded_signup',
        connectedAt: now,
        disconnectedAt: null,
        updatedAt: now,
      };
      // Switch smoothly to Automatic Cloud API mode once a real number is connected
      state.whatsappSettings.messagingMode = 'automatic';
      state.whatsappSettings.updatedAt = now;
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'WHATSAPP_CONNECTED',
        'whatsapp',
        targetPhoneId,
        `Connected WhatsApp Business number ${state.whatsappConnection.displayPhoneNumber}`,
      );
      return state.whatsappConnection;
    });

    broadcastEvent('whatsapp.updated', { status: 'connected' });
    res.json({ connection, webhookWarning: webhookWarning || undefined });
  });

  // Admin: Verify live Meta connection health (works for env vars OR Embedded Signup)
  app.post('/api/admin/whatsapp/health', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const result = await withWriteLock(async (state) => {
      const health = await refreshConnectionHealth(state);
      return {
        health,
        connection: state.whatsappConnection,
        envStatus: getWhatsAppPublicEnvStatus(state.whatsappWebhookVerifyToken, true),
      };
    });
    broadcastEvent('whatsapp.updated', { status: result.connection.status });
    res.json({
      ok: result.health.ok,
      error: result.health.error,
      connection: result.connection,
      envStatus: result.envStatus,
    });
  });

  // Admin: Disconnect WhatsApp Business number
  app.post('/api/admin/whatsapp/disconnect', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const connection = await withWriteLock((state) => {
      const now = new Date().toISOString();
      state.whatsappSecret = null;
      state.whatsappConnection = {
        ...state.whatsappConnection,
        status: 'disconnected',
        displayPhoneNumber: '',
        phoneNumberId: '',
        wabaId: '',
        verificationStatus: 'NOT_VERIFIED',
        qualityRating: '',
        tokenExpiresAt: null,
        credentialSource: 'none',
        lastError: '',
        disconnectedAt: now,
        updatedAt: now,
      };
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'WHATSAPP_DISCONNECTED',
        'whatsapp',
        'default',
        'Disconnected WhatsApp Business number',
      );
      return state.whatsappConnection;
    });
    broadcastEvent('whatsapp.updated', { status: 'disconnected' });
    res.json({ connection });
  });

  // Admin: Send real test message to an authorized recipient (NEVER simulated)
  app.post('/api/admin/whatsapp/test', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = whatsappTestMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid test recipient.' });
      return;
    }
    const e164 = normalizeWhatsAppE164(parsed.data.recipientNumber, parsed.data.countryCode);
    if (!e164) {
      res.status(400).json({ error: 'Enter a valid WhatsApp phone number including country code.' });
      return;
    }

    const state = await loadState();
    const creds = resolveMetaCredentials(
      state.whatsappConnection.phoneNumberId,
      state.whatsappConnection.wabaId,
      state.whatsappSecret,
    );
    if (!creds) {
      res.status(503).json({
        error:
          'WhatsApp Business Cloud API is not connected. Configure Meta server secrets or complete Connect WhatsApp first.',
      });
      return;
    }

    const tpl = parsed.data.templateId
      ? state.whatsappTemplates.find((t) => t.id === parsed.data.templateId)
      : undefined;

    let previewText = parsed.data.customMessage?.trim() || '';
    let apiRes;

    if (tpl) {
      const sampleVars = {
        ...SAMPLE_PREVIEW_VARIABLES,
        gym_name: state.settings.gymName || 'MUFSA GYM',
        gym_contact_number: state.whatsappSettings.ownerContactNumber || state.settings.contactNumber || '',
      };
      previewText = renderWhatsAppTemplate(tpl.body, sampleVars);
      const mapped = buildMetaTemplatePayload(tpl.body, sampleVars);

      if (tpl.approvalStatus === 'Approved') {
        apiRes = await sendMetaTemplateMessage({
          phoneNumberId: creds.phoneNumberId,
          accessToken: creds.accessToken,
          recipientE164: e164,
          templateName: tpl.metaTemplateName,
          language: tpl.language,
          parameterValues: mapped.parameterValues,
        });
      } else {
        // Text messages require an active 24h customer service window; send official text attempt transparently
        apiRes = await sendMetaTextMessage({
          phoneNumberId: creds.phoneNumberId,
          accessToken: creds.accessToken,
          recipientE164: e164,
          text: `[TEST PREVIEW]\n\n${previewText}`,
        });
      }
    } else {
      previewText =
        previewText ||
        `Test message from ${state.settings.gymName || 'MUFSA GYM'} WhatsApp Business Automation.`;
      apiRes = await sendMetaTextMessage({
        phoneNumberId: creds.phoneNumberId,
        accessToken: creds.accessToken,
        recipientE164: e164,
        text: previewText,
      });
    }

    const now = new Date().toISOString();
    await withWriteLock((s) => {
      if (apiRes.isTokenExpired) {
        s.whatsappConnection.status = 'token_expired';
        s.whatsappConnection.lastError = apiRes.errorMessage || 'Access token expired.';
      }
      s.whatsappLogs.unshift({
        id: crypto.randomUUID(),
        queueId: null,
        dedupeKey: `test:${Date.now()}`,
        wamid: apiRes.data?.messages?.[0]?.id || '',
        messageType: 'test',
        memberId: null,
        memberCode: 'TEST',
        customerName: 'Authorized Test Recipient',
        membershipId: null,
        recipientE164: e164,
        templateName: tpl?.metaTemplateName || 'text_test',
        messagePreview: previewText,
        scheduledDate: getTodayIST(),
        sentAt: apiRes.ok ? now : null,
        deliveredAt: null,
        readAt: null,
        failedAt: apiRes.ok ? null : now,
        deliveryStatus: apiRes.ok ? 'sent' : 'failed',
        readStatus: 'Not Read',
        failureReason: apiRes.ok ? '' : apiRes.errorMessage || 'Meta Cloud API rejected test message.',
        metaErrorCode: apiRes.ok ? '' : apiRes.errorCode || String(apiRes.status),
        attempts: 1,
        createdAt: now,
        updatedAt: now,
      });
    });

    broadcastEvent('whatsapp.updated', { test: true });
    if (!apiRes.ok) {
      res.status(apiRes.status && apiRes.status >= 400 ? apiRes.status : 502).json({
        error: apiRes.errorMessage || 'Meta Cloud API rejected the test message.',
        errorCode: apiRes.errorCode,
      });
      return;
    }
    res.json({ ok: true, wamid: apiRes.data?.messages?.[0]?.id || '' });
  });

  // Admin: Templates CRUD + Reset + Submit to Meta + Sync status
  app.get('/api/admin/whatsapp/templates', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({ templates: state.whatsappTemplates });
  });

  app.put('/api/admin/whatsapp/templates/:id', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const parsed = whatsappTemplateUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid template data.' });
      return;
    }
    try {
      const template = await withWriteLock((state) => {
        const tpl = state.whatsappTemplates.find((t) => t.id === id);
        if (!tpl) throw new Error('NOT_FOUND');
        const bodyChanged = tpl.body !== parsed.data.body;
        tpl.name = parsed.data.name;
        tpl.enabled = parsed.data.enabled;
        if (bodyChanged) {
          // Keep previously approved body active until the edited version is approved by Meta
          if (tpl.approvalStatus === 'Approved' && !tpl.approvedBody) {
            tpl.approvedBody = tpl.body;
          }
          tpl.body = parsed.data.body;
          tpl.version += 1;
          tpl.approvalStatus = tpl.approvedBody ? 'Pending Approval' : 'Draft';
          tpl.rejectionReason = '';
        }
        tpl.updatedAt = new Date().toISOString();
        recordAudit(
          state,
          req.admin?.email || 'admin',
          'UPDATE_WA_TEMPLATE',
          'whatsapp_template',
          tpl.id,
          `Updated WhatsApp template "${tpl.name}" (v${tpl.version})`,
        );
        return tpl;
      });
      broadcastEvent('whatsapp.updated', { templateId: template.id });
      res.json({ template });
    } catch {
      res.status(404).json({ error: 'Template not found.' });
    }
  });

  app.post('/api/admin/whatsapp/templates/:id/reset', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    try {
      const template = await withWriteLock((state) => {
        const tpl = state.whatsappTemplates.find((t) => t.id === id);
        if (!tpl) throw new Error('NOT_FOUND');
        tpl.body = tpl.defaultBody;
        tpl.version += 1;
        tpl.approvalStatus = tpl.approvedBody ? 'Pending Approval' : 'Draft';
        tpl.rejectionReason = '';
        tpl.updatedAt = new Date().toISOString();
        return tpl;
      });
      res.json({ template });
    } catch {
      res.status(404).json({ error: 'Template not found.' });
    }
  });

  app.post('/api/admin/whatsapp/templates/:id/submit', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const state = await loadState();
    const tpl = state.whatsappTemplates.find((t) => t.id === id);
    if (!tpl) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    const creds = resolveMetaCredentials(
      state.whatsappConnection.phoneNumberId,
      state.whatsappConnection.wabaId,
      state.whatsappSecret,
    );
    if (!creds || !creds.wabaId) {
      res.status(503).json({
        error:
          'Connect your WhatsApp Business Account (WHATSAPP_BUSINESS_ACCOUNT_ID and WHATSAPP_ACCESS_TOKEN) before submitting templates for Meta approval.',
      });
      return;
    }

    const mapped = buildMetaTemplatePayload(tpl.body, SAMPLE_PREVIEW_VARIABLES);
    const metaName = `${tpl.metaTemplateName}_v${tpl.version}`;
    const apiRes = await submitMetaMessageTemplate({
      wabaId: creds.wabaId,
      accessToken: creds.accessToken,
      name: metaName,
      category: 'UTILITY',
      language: tpl.language,
      metaBody: mapped.metaBody,
      exampleValues: mapped.parameterValues,
    });

    if (!apiRes.ok) {
      res.status(apiRes.status && apiRes.status >= 400 ? apiRes.status : 502).json({
        error: apiRes.errorMessage || 'Meta rejected template submission.',
      });
      return;
    }

    const updated = await withWriteLock((s) => {
      const target = s.whatsappTemplates.find((t) => t.id === id)!;
      const statusRaw = String(apiRes.data?.status || 'PENDING').toUpperCase();
      target.metaTemplateId = String(apiRes.data?.id || target.metaTemplateId);
      target.metaTemplateName = metaName;
      target.lastSubmittedAt = new Date().toISOString();
      if (statusRaw === 'APPROVED') {
        target.approvalStatus = 'Approved';
        target.approvedBody = target.body;
        target.lastApprovedAt = target.lastSubmittedAt;
      } else if (statusRaw === 'REJECTED') {
        target.approvalStatus = 'Rejected';
      } else {
        target.approvalStatus = 'Pending Approval';
      }
      target.updatedAt = target.lastSubmittedAt;
      return target;
    });
    res.json({ template: updated });
  });

  app.post('/api/admin/whatsapp/templates/:id/sync', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const state = await loadState();
    const tpl = state.whatsappTemplates.find((t) => t.id === id);
    if (!tpl) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    const creds = resolveMetaCredentials(
      state.whatsappConnection.phoneNumberId,
      state.whatsappConnection.wabaId,
      state.whatsappSecret,
    );
    if (!creds || !creds.wabaId) {
      res.status(503).json({ error: 'WhatsApp Business Account credentials are not configured.' });
      return;
    }

    const apiRes = await fetchMetaTemplateStatus({
      wabaId: creds.wabaId,
      accessToken: creds.accessToken,
      templateName: tpl.metaTemplateName,
    });
    if (!apiRes.ok) {
      res.status(502).json({ error: apiRes.errorMessage || 'Failed to check Meta template status.' });
      return;
    }

    const match = apiRes.data?.data?.find((d) => d.name === tpl.metaTemplateName);
    if (!match) {
      res.status(404).json({ error: `Template "${tpl.metaTemplateName}" was not found on Meta Business Manager.` });
      return;
    }

    const updated = await withWriteLock((s) => {
      const target = s.whatsappTemplates.find((t) => t.id === id)!;
      const st = String(match.status || '').toUpperCase();
      if (st === 'APPROVED') {
        target.approvalStatus = 'Approved';
        target.approvedBody = target.body;
        target.rejectionReason = '';
        target.lastApprovedAt = new Date().toISOString();
      } else if (st === 'REJECTED') {
        target.approvalStatus = 'Rejected';
        target.rejectionReason = match.rejected_reason || 'Rejected by Meta review.';
      } else {
        target.approvalStatus = 'Pending Approval';
      }
      target.metaTemplateId = match.id;
      target.updatedAt = new Date().toISOString();
      return target;
    });
    res.json({ template: updated });
  });

  // Admin: Automation Settings
  app.get('/api/admin/whatsapp/settings', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({ settings: state.whatsappSettings });
  });

  app.put('/api/admin/whatsapp/settings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = whatsappSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid WhatsApp settings.' });
      return;
    }
    const settings = await withWriteLock((state) => {
      const uniqueOffsets = Array.from(new Set(parsed.data.reminderOffsets)).sort((a, b) => a - b);
      state.whatsappSettings = {
        ...state.whatsappSettings,
        ...parsed.data,
        reminderOffsets: uniqueOffsets as typeof state.whatsappSettings.reminderOffsets,
        updatedAt: new Date().toISOString(),
      };
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'UPDATE_WA_SETTINGS',
        'whatsapp_settings',
        'default',
        `Updated WhatsApp automation settings (paused=${!parsed.data.automationEnabled})`,
      );
      return state.whatsappSettings;
    });
    broadcastEvent('whatsapp.updated', { settingsUpdated: true });
    res.json({ settings });
  });

  // Admin: Switch between Manual WhatsApp Mode (wa.me) and Automatic Cloud API Mode
  app.put('/api/admin/whatsapp/mode', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const mode = req.body?.messagingMode === 'automatic' ? 'automatic' : req.body?.messagingMode === 'manual' ? 'manual' : null;
    if (!mode) {
      res.status(400).json({ error: 'Invalid messaging mode. Expected "manual" or "automatic".' });
      return;
    }
    const settings = await withWriteLock((state) => {
      state.whatsappSettings.messagingMode = mode;
      state.whatsappSettings.updatedAt = new Date().toISOString();
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'WHATSAPP_MODE_CHANGED',
        'whatsapp_settings',
        'default',
        `Switched WhatsApp mode to ${mode}`,
      );
      return state.whatsappSettings;
    });
    broadcastEvent('whatsapp.updated', { mode });
    res.json({ settings });
  });

  // Admin: Manual WhatsApp Mode recipients with auto-filled wa.me click-to-chat links
  app.get('/api/admin/whatsapp/manual-recipients', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const state = await loadState();
    res.json({ recipients: buildManualRecipients(state) });
  });

  // Admin: Record owner-confirmed manual wa.me send (NEVER auto-logged just from opening link)
  app.post('/api/admin/whatsapp/manual-log', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = whatsappManualLogSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid manual log payload.' });
      return;
    }
    const result = await withWriteLock((state) =>
      logManualWhatsAppConfirmation(state, {
        ...parsed.data,
        adminEmail: req.admin?.email || 'admin',
      }),
    );
    if (!result.ok) {
      res.status(404).json({ error: result.error || 'Could not log manual WhatsApp send.' });
      return;
    }
    broadcastEvent('whatsapp.updated', { manualLogged: result.log?.id });
    res.json({ ok: true, log: result.log });
  });

  // Admin: Message History & Queue Actions
  app.get('/api/admin/whatsapp/messages', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = await loadState();
    const search = String(req.query.search || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || 'ALL').toLowerCase();
    const dateFilter = String(req.query.date || '').trim();

    // Merge real logs + active queued/scheduled items without duplicates
    const loggedQueueIds = new Set(state.whatsappLogs.map((l) => l.queueId).filter(Boolean));
    const combined: Array<Record<string, unknown>> = [
      ...state.whatsappLogs.map((l) => ({ ...l, recordKind: 'log' })),
      ...state.whatsappQueue
        .filter((q) => !loggedQueueIds.has(q.id))
        .map((q) => ({
          id: q.id,
          queueId: q.id,
          dedupeKey: q.dedupeKey,
          wamid: '',
          messageType: q.messageType,
          memberId: q.memberId,
          memberCode: q.memberCode,
          customerName: q.customerName,
          membershipId: q.membershipId,
          recipientE164: q.recipientE164,
          templateName: q.templateName,
          messagePreview: q.renderedBody,
          scheduledDate: q.dueDate || q.scheduledFor.slice(0, 10),
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          failedAt: null,
          deliveryStatus: q.status,
          readStatus: 'Not Read',
          failureReason: q.lastError,
          metaErrorCode: '',
          attempts: q.attempts,
          createdAt: q.createdAt,
          updatedAt: q.updatedAt,
          recordKind: 'queue',
        })),
    ];

    const filtered = combined
      .filter((row) => {
        if (statusFilter !== 'all' && String(row.deliveryStatus).toLowerCase() !== statusFilter) {
          return false;
        }
        if (dateFilter) {
          const d1 = String(row.scheduledDate || '');
          const d2 = String(row.sentAt || row.createdAt || '').slice(0, 10);
          if (d1 !== dateFilter && d2 !== dateFilter) return false;
        }
        if (search) {
          const hay = `${row.customerName} ${row.memberCode} ${row.recipientE164} ${row.messageType} ${row.messagePreview}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

    res.json({ messages: filtered });
  });

  app.post('/api/admin/whatsapp/messages/:id/retry', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const result = await withWriteLock(async (state) => {
      const log = state.whatsappLogs.find((l) => l.id === id);
      const queueId = log?.queueId || id;
      const q = state.whatsappQueue.find((x) => x.id === queueId);
      if (!q) return { error: 'Queue entry not found for retry.' };
      if (q.status === 'cancelled') return { error: 'Cancelled messages cannot be retried.' };
      q.status = 'pending';
      q.nextAttemptAt = null;
      q.updatedAt = new Date().toISOString();
      const proc = await processWhatsAppQueue(state, { onlyQueueIds: [q.id] });
      return { ok: true, proc };
    });
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    broadcastEvent('whatsapp.updated', { retried: id });
    res.json(result);
  });

  app.post('/api/admin/whatsapp/messages/:id/cancel', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const updated = await withWriteLock((state) => {
      const q = state.whatsappQueue.find((x) => x.id === id);
      if (!q) return null;
      if (!['pending', 'scheduled'].includes(q.status)) return null;
      q.status = 'cancelled';
      q.lastError = `Cancelled by ${req.admin?.email || 'owner'}`;
      q.updatedAt = new Date().toISOString();
      return q;
    });
    if (!updated) {
      res.status(400).json({ error: 'Only pending or scheduled messages can be cancelled.' });
      return;
    }
    broadcastEvent('whatsapp.updated', { cancelled: id });
    res.json({ ok: true, item: updated });
  });

  app.post('/api/admin/whatsapp/reminders/send-now', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const memberId = String(req.body?.memberId || '').trim();
    if (!memberId) {
      res.status(400).json({ error: 'Member ID is required.' });
      return;
    }
    const result = await withWriteLock(async (state) => {
      const queued = queueManualReminder(state, memberId);
      if (!queued.ok || !queued.queueItem) return queued;
      const proc = await processWhatsAppQueue(state, { onlyQueueIds: [queued.queueItem.id] });
      return { ok: true, queueItem: queued.queueItem, proc };
    });
    if (!result.ok) {
      res.status(400).json({ error: 'error' in result ? result.error : 'Unable to send reminder.' });
      return;
    }
    broadcastEvent('whatsapp.updated', { sentNow: memberId });
    res.json(result);
  });

  app.post('/api/admin/whatsapp/process-queue', requireAdmin, async (_req: AuthedRequest, res: Response) => {
    const result = await withWriteLock((state) => processWhatsAppQueue(state));
    broadcastEvent('whatsapp.updated', result);
    res.json({ ok: true, ...result });
  });

  // Admin: Manage per-member WhatsApp consent / opt-out
  app.post('/api/admin/members/:id/whatsapp-consent', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const consentStatus = Boolean(req.body?.consentStatus);
    const optedOut = Boolean(req.body?.optedOut);
    const countryCode = String(req.body?.countryCode || '+91').trim();

    try {
      const updated = await withWriteLock((state) => {
        const member = state.members.find((m) => m.id === id);
        if (!member) throw new Error('NOT_FOUND');
        const e164 =
          normalizeWhatsAppE164(
            String(req.body?.whatsappNumber || member.whatsappNumberE164 || member.whatsappNumber),
            countryCode,
          );
        if (!e164) throw new Error('INVALID_WHATSAPP');

        const nowIso = new Date().toISOString();
        member.whatsappCountryCode = countryCode;
        member.whatsappNumberE164 = e164;
        member.whatsappOptIn = consentStatus;
        if (consentStatus && !member.whatsappConsentAt) member.whatsappConsentAt = nowIso;
        member.whatsappOptedOut = optedOut;
        member.whatsappOptedOutAt = optedOut ? nowIso : null;
        member.updatedAt = nowIso;

        const consent = upsertConsentRecord(state, {
          memberId: member.id,
          fullName: member.fullName,
          whatsappNumberE164: e164,
          countryCode,
          consentStatus,
          optedOut,
          optOutReason: optedOut ? `Disabled by ${req.admin?.email || 'owner'}` : '',
          source: 'admin',
        });

        if (!consentStatus || optedOut) {
          cancelPendingMembershipReminders(state, member.id, 'WhatsApp consent disabled.');
        }

        recordAudit(
          state,
          req.admin?.email || 'admin',
          'UPDATE_WA_CONSENT',
          'member',
          member.id,
          `Updated WhatsApp consent for ${member.memberCode} (optIn=${consentStatus}, optedOut=${optedOut})`,
        );
        return { member, consent };
      });
      broadcastEvent('member.updated', { id });
      res.json(updated);
    } catch (err) {
      const msg = getClientErrorMessage(err);
      if (msg === 'INVALID_WHATSAPP') return void res.status(400).json({ error: 'Invalid WhatsApp phone number.' });
      res.status(404).json({ error: 'Member not found.' });
    }
  });

  // Admin: Download clean project source ZIP (excludes secrets, runtime data, node_modules, dist)
  app.get('/api/admin/export-project-zip', requireAdmin, async (req: AuthedRequest, res: Response) => {
        const projectRoot = process.cwd();
    const skipDirs = new Set([
      'node_modules',
      'dist',
      'build',
      '.git',
      '.playwright-cli',
      'coverage',
      'data',
      '__pycache__',
    ]);
    try {
      const zip = new JSZip();
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (skipDirs.has(entry.name)) continue;
            walk(full);
          } else if (entry.isFile()) {
            if (/\.(zip|pem|key)$/i.test(entry.name)) continue;
            if (entry.name.startsWith('.env') && entry.name !== '.env.example') continue;
            if (entry.name === '.wa-key' || entry.name === 'mufsa-gym-store.json') continue;
            const rel = path.relative(projectRoot, full);
            const arcname = path.posix.join('mufsa-gym', rel.split(path.sep).join('/'));
            zip.file(arcname, fs.readFileSync(full));
          }
        }
      };
      walk(projectRoot);
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="mufsa-gym-project.zip"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP creation failed.' });
      }
      return;
    }
    void withWriteLock((state) => {
      recordAudit(
        state,
        req.admin?.email || 'admin',
        'EXPORT_PROJECT_ZIP',
        'system',
        'project',
        'Downloaded clean project source ZIP archive',
      );
    });
  });

  // Unknown API route handler
  app.use('/api/*', async (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  // ---------------------------------------------------------------------------
  // VITE MIDDLEWARE (Dev) / STATIC SERVING (Prod)
  // ---------------------------------------------------------------------------
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', async (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Lightweight background scheduler (runs every 60s when server stays alive)
  // For serverless production (Vercel/closed laptop), use Supabase Cron -> process-whatsapp-queue.
  setInterval(async () => {
    try {
      const state = await loadState();
      const hasDue =
        state.whatsappSettings.automationEnabled &&
        (state.whatsappQueue.some((q) => (q.status === 'pending' || q.status === 'scheduled') && q.scheduledFor <= new Date().toISOString()) ||
          state.whatsappSettings.feesReminderEnabled);
      if (!hasDue) return;
      void withWriteLock((s) => processWhatsAppQueue(s)).then(
        (r) => {
          if (r.sent > 0 || r.failed > 0 || r.cancelled > 0) {
            broadcastEvent('whatsapp.updated', r);
          }
        },
        () => {},
      );
    } catch {
      // ignore scheduler errors
    }
  }, 60_000).unref();

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MUFSA GYM server listening on http://localhost:${port}`);
  });
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start MUFSA GYM server:', err);
    process.exit(1);
  });
}
