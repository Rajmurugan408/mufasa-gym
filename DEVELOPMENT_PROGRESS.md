# MUFSA GYM — Development Progress

## Completed Phases

- **Phase 1 — Project Setup & Design System**
  - Configured `#080808` obsidian canvas, `#151518` surfaces, `#8B5CF6` / `#6D28D9` violet accents, `Poppins`, `Inter`, and `JetBrains Mono` typography.
  - Generated 4 original high-resolution gym photographs saved under `/src/assets/images/`.
  - Updated `metadata.json`, `index.html`, `src/index.css`, `.env.example`, and `package.json`.

- **Phase 2 — Database Architecture, Security & Authentication**
  - Created complete Supabase PostgreSQL migration: `/supabase/migrations/0001_mufsa_gym_schema.sql` covering all 11 tables (`admin_profiles`, `registrations`, `members`, `membership_plans`, `memberships`, `payments`, `attendance`, `fitness_progress`, `notifications`, `gym_settings`, `audit_logs`), PKs, FKs, unique indexes, RLS policies, Storage bucket policies, Realtime publications, and `approve_registration_atomic` RPC.
  - Created Supabase Edge Function: `/supabase/functions/submit-registration/index.ts`.
  - Built Express server-side persistent backend (`server.ts`, `src/server/store.ts`, `src/server/auth.ts`, `src/server/events.ts`) with scrypt password hashing, one-time initial admin claim setup, opaque Bearer session tokens (held strictly in React memory), rate limiting, and atomic file persistence when Supabase environment variables are not configured.

- **Phase 3 — Customer Self-Registration Flow**
  - Built public welcome landing page (`/`) with live membership plans from the database.
  - Built mobile-first 4-step registration wizard (`/register`) with DOB-to-age auto calculation, adult BMI calculation, optional compressed photo upload, live plan selection, Zod validation, honeypot spam protection, duplicate prevention, and confirmation page (`/success`) showing `REG-XXXXXX`.

- **Phase 4 — Admin Dashboard & Realtime Registration Approval**
  - Built collapsible `AdminLayout` sidebar with live SSE updates and pending badge count.
  - Built `DashboardPage` with real database statistics (zero fake data), 5 Recharts visualizations, recent registrations/payments, upcoming expirations, pending payment alerts, today's birthdays, and quick actions.
  - Built `RegistrationsPage` with status filters, search, date filter, rejection workflow, and atomic approval modal generating `MFG-XXXXXX` and optional receipt `RCP-XXXXXX`.

- **Phase 5 — Member Database & Excel Integration**
  - Built `AddMemberPage` (manual member entry) and `MembersPage` (Excel-style sortable/filterable grid with column toggles, sticky header, pagination, archive/restore, CSV/XLSX export, template download, and Excel import preview).
  - Built `MemberDetailPage` with profile editing, membership renewal, balance payment collection, weight progress chart & log, ID card PDF, payment receipts, and WhatsApp reminder link.

- **Phase 6 — Plans & Payments**
  - Built `PlansPage` (CRUD + activate/deactivate) and `PaymentsPage` (daily/monthly/yearly totals, idempotent balance payments, PDF receipt generation, print).

- **Phase 7 — Attendance & Expiry Reminders**
  - Built `AttendancePage` (Asia/Kolkata timestamps, quick search, duplicate active check-in block, expired membership warning, Excel export).
  - Built `ExpiryPage` (6 segmented queues with pre-filled WhatsApp click-to-chat links).

- **Phase 8 — QR Code & PDF Generation**
  - Built `QrCodePage` with high-contrast scannable QR code, localhost warning, PNG download, printable A4 PDF poster, WhatsApp share, and link copy.

- **Phase 9 — Reports & Settings**
  - Built `ReportsPage` with date range filters, 7-sheet Excel workbook snapshot export, CSV, PDF reports, and print option.
  - Built `SettingsPage` for persistent gym branding, terms, receipt details, WhatsApp templates, registration URL, and admin password changes.

- **Phase 10 — Official WhatsApp Business Automation System**
  - Added decoupled pure business logic module `src/lib/whatsappLogic.ts` with 10/10 passing unit tests (`src/lib/whatsappLogic.test.ts`): E.164 phone normalization (India `+91` default + international), 13 dynamic placeholder interpolation, Meta numbered parameter mapping, consent/approval/dedupe enforcement, renewal vs. fees reminder wording selection, `Asia/Kolkata` offset scheduling, pre-send live eligibility recheck, monotonic status merge (`read` never regresses to `delivered`), HMAC-SHA256 webhook signature verification, and `STOP`/`START` opt-out detection.
  - Added non-destructive Supabase migration `/supabase/migrations/0002_whatsapp_automation.sql` creating 6 RLS-protected tables (`whatsapp_connections`, `whatsapp_settings`, `whatsapp_templates`, `whatsapp_consents`, `whatsapp_message_queue`, `whatsapp_message_logs`) plus safe column additions on `registrations` and `members`.
  - Added Supabase Edge Functions:
    - `/supabase/functions/whatsapp-webhook/index.ts` (Meta webhook challenge + HMAC verification + real delivery/read updates + `STOP`/`START` opt-out sync).
    - `/supabase/functions/process-whatsapp-queue/index.ts` (cron worker that runs even when the owner browser/computer is closed).
  - Added real Meta WhatsApp Business Cloud API v21.0 client (`src/server/whatsappApi.ts`) with AES-256-GCM server-side token encryption (no secrets exposed to frontend), Embedded Signup OAuth code exchange, health checks, template submission & approval sync, rate-limit backoff, and token expiry detection. Zero simulated connections or fake delivery statuses.
  - Added server-side queue & scheduler engine (`src/server/whatsappEngine.ts`) hooked directly into `server.ts` for registration approval welcome triggers, full-payment reminder cancellation, renewal reminder cancellation, archive/opt-out cancellation, and 60-second background queue processing.
  - Updated `RegisterPage.tsx` with country code selector (`+91` default + international codes) and optional WhatsApp consent checkbox (registration works with or without consent).
  - Updated `AddMemberPage.tsx` with optional WhatsApp consent checkbox and `MemberDetailPage.tsx` with WhatsApp opt-in/opt-out status and owner toggle.
  - Added compact **WhatsApp Business** connection card on `DashboardPage.tsx`, **"WhatsApp Automation"** sidebar menu item (`AdminLayout.tsx`), and full 5-tab `/admin/whatsapp` console (`Overview`, `Connect WhatsApp`, `Message Templates`, `Automation Settings`, `Message History`).

## Tests & Verification
- **Unit Tests**: Passed 9/9 (`src/lib/gymLogic.test.ts`) and 10/10 (`src/lib/whatsappLogic.test.ts`).
- **Completed & Verified Locally**: Pure business logic, database migration files, Edge Functions, real Meta Cloud API client wiring, webhook HMAC verification, opt-out handling, duplicate prevention, full-payment & renewal cancellation rules, UI components, TypeScript compilation, Vite build, and browser inspection.
- **Requires Live Meta Credentials (Untested End-to-End Against Meta Servers)**:
  - Opening the live Meta Embedded Signup popup and completing phone verification.
  - Submitting edited templates to Meta Business Manager and receiving live template approval.
  - Sending real WhatsApp messages to an authorized test recipient and receiving live `delivered`/`read` webhooks from Meta.

## External Configuration Instructions

### 1. Required Server-Side Secrets (Settings → Secrets or Vercel Env Vars)
Never prefix these with `VITE_`:
- `META_APP_ID` — Meta Developer App ID
- `META_APP_SECRET` — Meta App Secret (used for OAuth code exchange & webhook HMAC verification)
- `META_EMBEDDED_SIGNUP_CONFIG_ID` — Facebook Login for Business Embedded Signup Configuration ID
- `WHATSAPP_ACCESS_TOKEN` — Permanent System User access token (with `whatsapp_business_messaging` & `whatsapp_business_management`)
- `WHATSAPP_PHONE_NUMBER_ID` — Connected WhatsApp Business Phone Number ID
- `WHATSAPP_BUSINESS_ACCOUNT_ID` — WhatsApp Business Account ID (WABA ID)
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — Random secret string for webhook verification challenge
- `WHATSAPP_TOKEN_ENCRYPTION_KEY` — 32+ character key for encrypting stored tokens at rest
- `CRON_SECRET` — Bearer secret protecting scheduled cron invocations

### 2. Supabase Migration & Edge Functions Setup
1. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. Run migrations in order in Supabase SQL Editor or CLI:
   - `supabase/migrations/0001_mufsa_gym_schema.sql`
   - `supabase/migrations/0002_whatsapp_automation.sql`
3. Deploy Edge Functions with Supabase CLI:
   - `supabase functions deploy whatsapp-webhook`
   - `supabase functions deploy process-whatsapp-queue`
4. Set Supabase function secrets: `META_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `CRON_SECRET`.
5. Enable `pg_cron` and `pg_net` in Supabase, then uncomment and run the `cron.schedule(...)` block at the bottom of `0002_whatsapp_automation.sql` so scheduled reminders run every 5 minutes even when the dashboard and computer are closed.

### 3. Meta Webhook Configuration
1. In Meta Developers → WhatsApp → Configuration → Webhook:
   - **Callback URL**: `https://<your-domain>/api/webhooks/whatsapp` (or your Supabase `whatsapp-webhook` function URL)
   - **Verify Token**: exact value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
2. Subscribe to the **`messages`** webhook field to receive live delivery statuses (`sent`, `delivered`, `read`, `failed`) and inbound customer `STOP`/`START` opt-out keywords.

### 4. Meta WhatsApp Business Messaging Charges (Important)
- Meta charges per **delivered template message** based on message category and recipient country (India rate cards apply for `+91` numbers):
  - **Utility templates** (payment reminders, activation confirmations, renewal notices) carry the lowest business-initiated fee per delivered message.
  - **Marketing templates** carry a higher per-message fee — MUFSA GYM submits reminder/welcome templates under `UTILITY` where eligible.
  - **Service messages** (replies within a 24-hour customer-initiated window) include Meta's monthly free allowance per WhatsApp Business Account.
- Check current rates in **Meta Business Manager → Billing → WhatsApp Pricing**.

