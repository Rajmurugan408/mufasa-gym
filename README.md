# MUFSA GYM — Membership Management System

**Tagline:** TRAIN HARD. STAY STRONG.

A full-stack Gym Membership Management System featuring a mobile-first QR customer self-registration portal and a protected Admin Dashboard with real-time updates, atomic registration approval, Excel-style member database, payments, attendance tracking, WhatsApp expiry reminders, printable A4 QR posters, and 7-sheet Excel workbook exports.

---

## Features & Routes

**Public Routes**
- `/` — Gym welcome landing page with live membership plans from the database
- `/register` — 4-step mobile-first customer registration form (auto age, adult BMI, photo resize, validation, duplicate protection)
- `/success` — Confirmation screen displaying the customer's unique `REG-000001` ID
- `/login` — Secure admin login (includes first-run owner claim setup when `ADMIN_PASSWORD` is unset)

**Protected Admin Routes**
- `/admin` — Live statistics, 5 Recharts visualizations, recent activity, birthdays, and quick actions
- `/admin/registrations` — Real-time registration queue with review, rejection, and atomic approval (`MFG-000001`)
- `/admin/add-member` — Manual member registration sharing the same member database
- `/admin/members` — Excel-like sortable, filterable spreadsheet with column toggles, pagination, archive/restore, import preview, and `.xlsx`/`.csv` export
- `/admin/members/:id` — Individual member profile, weight progress chart, renewal, balance collection, PDF ID card, receipts, and WhatsApp link
- `/admin/attendance` — Daily check-in / check-out in `Asia/Kolkata` timezone with expired membership warnings and Excel export
- `/admin/plans` — Create, edit, price, activate, or deactivate membership plans
- `/admin/payments` — Daily/monthly/yearly collections, idempotent balance payments, and PDF receipts
- `/admin/expiry` — Expiring Today, 3/7/15 Days, Expired, and Pending Payments queues with WhatsApp click-to-chat reminders
- `/admin/reports` — Date-filtered reports, CSV/PDF downloads, and full 7-sheet Excel workbook snapshot
- `/admin/qrcode` — Permanent scannable registration QR code, PNG download, printable A4 PDF poster, and localhost URL check
- `/admin/settings` — Gym identity, timings, terms, receipt footer/prefix, WhatsApp reminder template, registration URL, and password update

---

## Database & Persistence Modes

### Mode A: Production Supabase PostgreSQL (Required for Vercel)
On Vercel the filesystem is read-only, so local JSON persistence cannot work. Set the Supabase variables below and the server reads/writes all data directly in Supabase PostgreSQL. If Supabase is configured, the server never falls back to memory or the local JSON file; a failed write returns an error.

1. Create a free Supabase project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in Supabase and run these migrations in order (they are safe and non-destructive):
   - `/supabase/migrations/0001_mufsa_gym_schema.sql`
   - `/supabase/migrations/0002_whatsapp_automation.sql`
   - `/supabase/migrations/0003_production_persistence.sql`
3. Create your owner account in **Supabase Authentication → Users** (disable public signups), then insert its `id` and `email` into `public.admin_profiles` with role `'owner'`.
4. Set these environment variables in Vercel (Project → Settings → Environment Variables):
   - `SUPABASE_URL` (server-side)
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side only — never prefix with `VITE_`)
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_PUBLIC_SITE_URL` (permanent production domain for QR codes)
   - `APP_URL` (same permanent production domain)
5. Optional: migrate existing local JSON data to Supabase without deleting rows:
   ```bash
   node scripts/migrate-json-to-supabase.mjs
   ```
   This script upserts existing records by primary key and does not delete or reset any table.

### Mode B: Local / Preview Server-Backed Persistent Mode
When Supabase environment variables are not set, the built-in Express server (`server.ts`) persists all records atomically to `data/mufsa-gym-store.json` (never `localStorage`), broadcasts live updates over Server-Sent Events (`/api/events`), and secures passwords using `crypto.scrypt`. On first visit to `/login`, claim your owner admin account using the inline setup form (or set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your environment). Use this mode for local development only, not for Vercel production.

---

## Local Installation

```bash
npm install
cp .env.example .env
npm run dev
```

Run unit tests:
```bash
npx --yes tsx --test src/lib/gymLogic.test.ts
```

Build for production:
```bash
npm run build
```

---

## Vercel Deployment Instructions

1. Push this repository to GitHub.
2. Import the project in Vercel.
3. Configure environment variables in Vercel: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `APP_URL`, `VITE_PUBLIC_SITE_URL`.
   - `SUPABASE_SERVICE_ROLE_KEY` is used only on the server. Never prefix it with `VITE_`.
   - Set `VITE_PUBLIC_SITE_URL` to your permanent production domain (e.g. `https://your-gym-domain.vercel.app`), never to a preview or branch deployment URL.
4. Deploy — `vercel.json` is pre-configured for SPA client routing.

⚠️ **Vercel Deployment Protection**: If Vercel's Deployment Protection blocks your public `/register` route, you must:
1. Go to your Vercel Project → Settings → Protection tab
2. Add an exception for `GET /register` and `POST /api/registrations/public`
3. Ensure 'Protect deployment branches' does not block your production branch
4. Alternatively, disable Deployment Protection temporarily during initial setup, then re-enable and add the routes to the exception list.

Without this exception, Vercel may return a 401 or redirect to an auth page when customers directly open `/register` or refresh the page.
5. After deployment, open `/admin/qrcode`, confirm your live HTTPS `/register` URL is set, and download the printable A4 reception poster PDF.

---

## Security Highlights
- Strict separation between public registration submission and admin operations.
- No hardcoded admin passwords or public admin signup.
- Session tokens are held in memory rather than `localStorage`.
- Server-side Zod validation, rate limiting, honeypot spam protection, and duplicate mobile prevention.
- Formula-injection sanitization on all exported CSV and Excel cells.
- Audit logging for admin mutations (`audit_logs`).
