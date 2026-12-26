-- ============================================================================
-- MUFSA GYM - WhatsApp Business Automation Schema Migration (Non-Destructive)
-- Adds 6 dedicated tables, safe column extensions on registrations/members,
-- Row Level Security (RLS), indexes, triggers, and optional pg_cron schedule.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Safe non-destructive columns on existing tables
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS whatsapp_country_code TEXT NOT NULL DEFAULT '+91',
  ADD COLUMN IF NOT EXISTS whatsapp_number_e164 TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_opted_out BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS whatsapp_opted_out_at TIMESTAMPTZ;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS whatsapp_country_code TEXT NOT NULL DEFAULT '+91',
  ADD COLUMN IF NOT EXISTS whatsapp_number_e164 TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_opted_out BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS whatsapp_opted_out_at TIMESTAMPTZ;

-- 1. whatsapp_connections (owner-scoped; secrets stored encrypted server-side only)
CREATE TABLE IF NOT EXISTS public.whatsapp_connections (
  id TEXT PRIMARY KEY DEFAULT 'default',
  status TEXT NOT NULL DEFAULT 'not_connected'
    CHECK (status IN ('not_connected', 'pending_verification', 'connected', 'token_expired', 'error', 'disconnected')),
  business_name TEXT NOT NULL DEFAULT 'MUFSA GYM',
  display_phone_number TEXT NOT NULL DEFAULT '',
  phone_number_id TEXT NOT NULL DEFAULT '',
  waba_id TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
  quality_rating TEXT NOT NULL DEFAULT '',
  encrypted_access_token TEXT NOT NULL DEFAULT '',
  token_iv TEXT NOT NULL DEFAULT '',
  token_auth_tag TEXT NOT NULL DEFAULT '',
  token_expires_at TIMESTAMPTZ,
  credential_source TEXT NOT NULL DEFAULT 'none'
    CHECK (credential_source IN ('env', 'embedded_signup', 'none')),
  last_health_check_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  connected_at TIMESTAMPTZ,
  disconnected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. whatsapp_settings
CREATE TABLE IF NOT EXISTS public.whatsapp_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  automation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  welcome_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  fees_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_offsets INTEGER[] NOT NULL DEFAULT ARRAY[0]::INTEGER[],
  send_time_hhmm TEXT NOT NULL DEFAULT '09:00' CHECK (send_time_hhmm ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  owner_contact_number TEXT NOT NULL DEFAULT '+91 98765 43210',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. whatsapp_templates
CREATE TABLE IF NOT EXISTS public.whatsapp_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT UNIQUE NOT NULL CHECK (category IN ('welcome', 'fees_reminder', 'renewal_reminder')),
  name TEXT NOT NULL,
  meta_template_name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  body TEXT NOT NULL,
  approved_body TEXT NOT NULL DEFAULT '',
  default_body TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  approval_status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (approval_status IN ('Draft', 'Pending Approval', 'Approved', 'Rejected')),
  meta_template_id TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  last_submitted_at TIMESTAMPTZ,
  last_approved_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. whatsapp_consents (authoritative opt-in & opt-out audit log)
CREATE TABLE IF NOT EXISTS public.whatsapp_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  registration_id UUID REFERENCES public.registrations(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL DEFAULT '',
  whatsapp_number_e164 TEXT NOT NULL CHECK (whatsapp_number_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  country_code TEXT NOT NULL DEFAULT '+91',
  consent_status BOOLEAN NOT NULL DEFAULT FALSE,
  consent_at TIMESTAMPTZ,
  opted_out BOOLEAN NOT NULL DEFAULT FALSE,
  opted_out_at TIMESTAMPTZ,
  opt_out_reason TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'registration' CHECK (source IN ('registration', 'admin', 'webhook')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_consents_e164
  ON public.whatsapp_consents (whatsapp_number_e164);

CREATE INDEX IF NOT EXISTS idx_wa_consents_member
  ON public.whatsapp_consents (member_id);

-- 5. whatsapp_message_queue (server-side scheduled message processor queue)
CREATE TABLE IF NOT EXISTS public.whatsapp_message_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key TEXT UNIQUE NOT NULL,
  message_type TEXT NOT NULL CHECK (message_type IN ('welcome', 'fees_reminder', 'renewal_reminder', 'test')),
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  member_code TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  membership_id UUID REFERENCES public.memberships(id) ON DELETE SET NULL,
  recipient_e164 TEXT NOT NULL,
  template_id UUID REFERENCES public.whatsapp_templates(id) ON DELETE SET NULL,
  template_name TEXT NOT NULL DEFAULT '',
  rendered_body TEXT NOT NULL,
  meta_parameter_values JSONB NOT NULL DEFAULT '[]'::JSONB,
  due_date DATE,
  offset_days INTEGER,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('pending', 'scheduled', 'sent', 'delivered', 'read', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_attempt_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_queue_due
  ON public.whatsapp_message_queue (status, scheduled_for, next_attempt_at);

-- 6. whatsapp_message_logs (real delivery/read logs synced from Meta webhooks)
CREATE TABLE IF NOT EXISTS public.whatsapp_message_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID REFERENCES public.whatsapp_message_queue(id) ON DELETE SET NULL,
  dedupe_key TEXT NOT NULL DEFAULT '',
  wamid TEXT NOT NULL DEFAULT '',
  message_type TEXT NOT NULL CHECK (message_type IN ('welcome', 'fees_reminder', 'renewal_reminder', 'test')),
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  member_code TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  membership_id UUID REFERENCES public.memberships(id) ON DELETE SET NULL,
  recipient_e164 TEXT NOT NULL,
  template_name TEXT NOT NULL DEFAULT '',
  message_preview TEXT NOT NULL DEFAULT '',
  scheduled_date DATE,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'scheduled', 'sent', 'delivered', 'read', 'failed', 'cancelled')),
  read_status TEXT NOT NULL DEFAULT 'Not Read'
    CHECK (read_status IN ('Not Read', 'Read', 'Unavailable')),
  failure_reason TEXT NOT NULL DEFAULT '',
  meta_error_code TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_logs_wamid ON public.whatsapp_message_logs (wamid);
CREATE INDEX IF NOT EXISTS idx_wa_logs_member ON public.whatsapp_message_logs (member_id);
CREATE INDEX IF NOT EXISTS idx_wa_logs_status ON public.whatsapp_message_logs (delivery_status, created_at DESC);

-- Triggers for updated_at
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'whatsapp_connections',
    'whatsapp_settings',
    'whatsapp_templates',
    'whatsapp_consents',
    'whatsapp_message_queue',
    'whatsapp_message_logs'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      tbl,
      tbl
    );
  END LOOP;
END;
$$;

-- Safe non-destructive seed defaults
INSERT INTO public.whatsapp_connections (id, status, business_name)
VALUES ('default', 'not_connected', 'MUFSA GYM')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.whatsapp_settings (id, automation_enabled, welcome_enabled, fees_reminder_enabled, reminder_offsets, send_time_hhmm, timezone)
VALUES ('default', TRUE, TRUE, TRUE, ARRAY[0]::INTEGER[], '09:00', 'Asia/Kolkata')
ON CONFLICT (id) DO NOTHING;

-- Row Level Security: ONLY authenticated MUFSA GYM admins can access these tables.
-- Encrypted access tokens are never readable by anon or customers.
ALTER TABLE public.whatsapp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_message_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_message_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'whatsapp_connections',
    'whatsapp_settings',
    'whatsapp_templates',
    'whatsapp_consents',
    'whatsapp_message_queue',
    'whatsapp_message_logs'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS admin_all_%s ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY admin_all_%s ON public.%I FOR ALL TO authenticated USING (public.is_gym_admin()) WITH CHECK (public.is_gym_admin())',
      tbl,
      tbl
    );
  END LOOP;
END;
$$;

-- Explicit view excluding encrypted credentials for safe frontend SELECT if needed
CREATE OR REPLACE VIEW public.whatsapp_connections_safe AS
SELECT
  id, status, business_name, display_phone_number, phone_number_id, waba_id,
  verification_status, quality_rating, token_expires_at, credential_source,
  last_health_check_at, last_error, connected_at, disconnected_at, updated_at
FROM public.whatsapp_connections;

-- Optional: Enable Supabase Cron (pg_cron + pg_net) after configuring project URL & CRON_SECRET
-- SELECT cron.schedule(
--   'mufsa-whatsapp-queue-every-5min',
--   '*/5 * * * *',
--   $$
--     SELECT net.http_post(
--       url := current_setting('app.settings.supabase_url') || '/functions/v1/process-whatsapp-queue',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'Authorization', 'Bearer ' || current_setting('app.settings.cron_secret')
--       ),
--       body := '{}'::jsonb
--     );
--   $$
-- );
