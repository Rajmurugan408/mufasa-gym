-- ============================================================================
-- MUFSA GYM - Production Persistence & Pagination Hardening (Non-Destructive)
-- Safe to run on an existing database. Adds missing columns, relaxes a check
-- constraint to support manual WhatsApp confirmation logs, and adds indexes
-- for fast member lookup and pagination at 1,000+ members.
-- Does NOT delete, truncate, or reset any data.
-- ============================================================================

-- 1. Queue <-> Log link column
ALTER TABLE public.whatsapp_message_queue
  ADD COLUMN IF NOT EXISTS log_id UUID;

-- 2. Manual WhatsApp confirmation channel column
ALTER TABLE public.whatsapp_message_logs
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'cloud_api';

-- 3. Allow 'manual_confirmed' delivery status on logs
DO $$
DECLARE
  cname TEXT;
BEGIN
  SELECT conname INTO cname
  FROM pg_constraint
  WHERE conrelid = 'public.whatsapp_message_logs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%delivery_status%';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.whatsapp_message_logs DROP CONSTRAINT %I', cname);
  END IF;
  ALTER TABLE public.whatsapp_message_logs
    ADD CONSTRAINT whatsapp_message_logs_delivery_status_check
    CHECK (delivery_status IN ('pending', 'scheduled', 'sent', 'delivered', 'read', 'failed', 'cancelled', 'manual_confirmed'));
END
$$;

-- 4. Indexes for fast lookups, search and pagination (1,000+ members)
CREATE INDEX IF NOT EXISTS idx_members_created_at
  ON public.members (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_members_member_code
  ON public.members (member_code);

CREATE INDEX IF NOT EXISTS idx_members_active_mobile
  ON public.members (mobile_number)
  WHERE is_archived = FALSE;

CREATE INDEX IF NOT EXISTS idx_members_full_name_lower
  ON public.members (lower(full_name));

CREATE INDEX IF NOT EXISTS idx_registrations_submitted_at
  ON public.registrations (submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_membership
  ON public.payments (membership_id);

CREATE INDEX IF NOT EXISTS idx_memberships_plan
  ON public.memberships (plan_id);
