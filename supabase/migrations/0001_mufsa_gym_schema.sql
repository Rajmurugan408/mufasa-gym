-- ============================================================================
-- MUFSA GYM - Complete Supabase PostgreSQL Schema Migration
-- Includes all 11 core tables, sequences, constraints, indexes, triggers,
-- Row Level Security (RLS), private photo storage policies, Realtime setup,
-- and atomic transaction-safe registration approval RPC.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequences for human-readable unique codes
CREATE SEQUENCE IF NOT EXISTS reg_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS member_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS receipt_code_seq START 1;

-- Updated timestamp trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. admin_profiles
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('owner', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper: Verify current authenticated user is an authorized MUFSA GYM admin
CREATE OR REPLACE FUNCTION public.is_gym_admin()
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_profiles WHERE id = auth.uid()
  );
$$;

-- 2. membership_plans
CREATE TABLE IF NOT EXISTS public.membership_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  duration_months INTEGER NOT NULL CHECK (duration_months >= 1 AND duration_months <= 60),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  description TEXT NOT NULL DEFAULT '',
  personal_training_included BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. registrations (public submissions -> Pending Approval)
CREATE TABLE IF NOT EXISTS public.registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_code TEXT UNIQUE NOT NULL DEFAULT ('REG-' || LPAD(nextval('reg_code_seq')::TEXT, 6, '0')),
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  age INTEGER NOT NULL CHECK (age >= 5 AND age <= 120),
  gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Other', 'Prefer not to say')),
  mobile_number TEXT NOT NULL CHECK (mobile_number ~ '^[6-9][0-9]{9}$'),
  whatsapp_number TEXT NOT NULL CHECK (whatsapp_number ~ '^[6-9][0-9]{9}$'),
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  emergency_contact_name TEXT NOT NULL,
  emergency_contact_number TEXT NOT NULL CHECK (emergency_contact_number ~ '^[6-9][0-9]{9}$'),
  profile_photo_url TEXT NOT NULL DEFAULT '',
  height_cm NUMERIC(6, 2) NOT NULL CHECK (height_cm > 0 AND height_cm <= 260),
  weight_kg NUMERIC(6, 2) NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 300),
  bmi NUMERIC(5, 1),
  fitness_goal TEXT NOT NULL,
  previous_gym_experience BOOLEAN NOT NULL DEFAULT FALSE,
  experience_duration TEXT NOT NULL DEFAULT '',
  personal_trainer_required BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_workout_time TEXT NOT NULL,
  medical_conditions TEXT NOT NULL DEFAULT '',
  previous_injuries TEXT NOT NULL DEFAULT '',
  preferred_joining_date DATE NOT NULL,
  preferred_plan_id UUID REFERENCES public.membership_plans(id) ON DELETE SET NULL,
  preferred_plan_name TEXT NOT NULL DEFAULT '',
  batch TEXT NOT NULL CHECK (batch IN ('Morning', 'Evening', 'Flexible')),
  additional_notes TEXT NOT NULL DEFAULT '',
  privacy_consent BOOLEAN NOT NULL CHECK (privacy_consent = TRUE),
  terms_accepted BOOLEAN NOT NULL CHECK (terms_accepted = TRUE),
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected')),
  rejection_reason TEXT NOT NULL DEFAULT '',
  approved_member_id UUID,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate active pending registrations for same mobile number
CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_pending_mobile
  ON public.registrations (mobile_number)
  WHERE status = 'Pending Approval';

CREATE INDEX IF NOT EXISTS idx_registrations_status_submitted
  ON public.registrations (status, submitted_at DESC);

-- 4. members
CREATE TABLE IF NOT EXISTS public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_code TEXT UNIQUE NOT NULL DEFAULT ('MFG-' || LPAD(nextval('member_code_seq')::TEXT, 6, '0')),
  registration_id UUID UNIQUE REFERENCES public.registrations(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  age INTEGER NOT NULL CHECK (age >= 5 AND age <= 120),
  gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Other', 'Prefer not to say')),
  mobile_number TEXT UNIQUE NOT NULL CHECK (mobile_number ~ '^[6-9][0-9]{9}$'),
  whatsapp_number TEXT NOT NULL CHECK (whatsapp_number ~ '^[6-9][0-9]{9}$'),
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  emergency_contact_name TEXT NOT NULL,
  emergency_contact_number TEXT NOT NULL CHECK (emergency_contact_number ~ '^[6-9][0-9]{9}$'),
  profile_photo_url TEXT NOT NULL DEFAULT '',
  height_cm NUMERIC(6, 2) NOT NULL CHECK (height_cm > 0 AND height_cm <= 260),
  weight_kg NUMERIC(6, 2) NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 300),
  bmi NUMERIC(5, 1),
  fitness_goal TEXT NOT NULL,
  previous_gym_experience BOOLEAN NOT NULL DEFAULT FALSE,
  experience_duration TEXT NOT NULL DEFAULT '',
  personal_trainer_required BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_workout_time TEXT NOT NULL DEFAULT '',
  medical_conditions TEXT NOT NULL DEFAULT '',
  previous_injuries TEXT NOT NULL DEFAULT '',
  assigned_trainer TEXT NOT NULL DEFAULT '',
  joining_date DATE NOT NULL,
  batch TEXT NOT NULL CHECK (batch IN ('Morning', 'Evening', 'Flexible')),
  admin_notes TEXT NOT NULL DEFAULT '',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_members_joining_date ON public.members (joining_date DESC);
CREATE INDEX IF NOT EXISTS idx_members_archived ON public.members (is_archived);

-- 5. memberships
CREATE TABLE IF NOT EXISTS public.memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.membership_plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL,
  duration_months INTEGER NOT NULL CHECK (duration_months >= 1),
  start_date DATE NOT NULL,
  expiry_date DATE NOT NULL CHECK (expiry_date >= start_date),
  base_price NUMERIC(12, 2) NOT NULL CHECK (base_price >= 0),
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  final_amount NUMERIC(12, 2) NOT NULL CHECK (final_amount >= 0),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Expired', 'Cancelled', 'Superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_memberships_member_expiry
  ON public.memberships (member_id, expiry_date DESC);

-- 6. payments
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT UNIQUE NOT NULL DEFAULT ('RCP-' || LPAD(nextval('receipt_code_seq')::TEXT, 6, '0')),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  membership_id UUID NOT NULL REFERENCES public.memberships(id) ON DELETE RESTRICT,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash', 'UPI')),
  transaction_ref TEXT NOT NULL DEFAULT '',
  payment_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments (payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_payments_member ON public.payments (member_id);

-- 7. attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  check_in_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  check_out_time TIMESTAMPTZ,
  membership_status_at_check_in TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate active check-ins for the same member
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_active_checkin
  ON public.attendance (member_id)
  WHERE check_out_time IS NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance (attendance_date DESC);

-- 8. fitness_progress
CREATE TABLE IF NOT EXISTS public.fitness_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  recorded_date DATE NOT NULL,
  weight_kg NUMERIC(6, 2) NOT NULL CHECK (weight_kg > 0),
  height_cm NUMERIC(6, 2) NOT NULL CHECK (height_cm > 0),
  bmi NUMERIC(5, 1),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('registration', 'payment', 'expiry', 'system')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  reference_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. gym_settings (singleton row id = 'default')
CREATE TABLE IF NOT EXISTS public.gym_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  gym_name TEXT NOT NULL DEFAULT 'MUFSA GYM',
  tagline TEXT NOT NULL DEFAULT 'TRAIN HARD. STAY STRONG.',
  logo_url TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT 'Anamalai',
  contact_number TEXT NOT NULL DEFAULT '+91 98765 43210',
  whatsapp_number TEXT NOT NULL DEFAULT '919876543210',
  email TEXT NOT NULL DEFAULT 'contact@mufsagym.com',
  opening_time TEXT NOT NULL DEFAULT '05:30 AM',
  closing_time TEXT NOT NULL DEFAULT '10:30 PM',
  registration_terms TEXT NOT NULL DEFAULT 'All members must follow gym hygiene, rack weights after use, and consult a physician before starting strenuous exercise.',
  privacy_policy TEXT NOT NULL DEFAULT 'Personal and medical information is used strictly for gym membership management and emergency response.',
  receipt_footer TEXT NOT NULL DEFAULT 'Thank you for training with MUFSA GYM. Fees once paid are non-refundable.',
  receipt_prefix TEXT NOT NULL DEFAULT 'RCP',
  reminder_template TEXT NOT NULL DEFAULT E'Hello [Member Name],\n\nGreetings from MUFSA GYM!\n\nYour gym membership expires on [Expiry Date]. Please renew your membership to continue your fitness journey.\n\nThank you,\nMUFSA GYM.',
  public_registration_url TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Attach updated_at triggers
CREATE TRIGGER trg_admin_profiles_updated BEFORE UPDATE ON public.admin_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_membership_plans_updated BEFORE UPDATE ON public.membership_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_registrations_updated BEFORE UPDATE ON public.registrations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_members_updated BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_memberships_updated BEFORE UPDATE ON public.memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_gym_settings_updated BEFORE UPDATE ON public.gym_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Default seed plans & settings (safe idempotent inserts)
INSERT INTO public.membership_plans (name, duration_months, price, description, personal_training_included, is_active)
VALUES
  ('1 Month', 1, 1500, 'Full gym floor access including strength & cardio zones.', FALSE, TRUE),
  ('3 Months', 3, 4000, 'Quarterly commitment with one complimentary fitness assessment.', FALSE, TRUE),
  ('6 Months', 6, 7200, 'Half-year membership with diet guidance & progress check-ins.', FALSE, TRUE),
  ('12 Months', 12, 12500, 'Best value annual membership with priority locker & quarterly assessments.', FALSE, TRUE)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.gym_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- ATOMIC TRANSACTION-SAFE REGISTRATION APPROVAL RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.approve_registration_atomic(
  p_registration_id UUID,
  p_plan_id UUID,
  p_joining_date DATE,
  p_start_date DATE,
  p_membership_fee NUMERIC,
  p_discount NUMERIC,
  p_initial_payment NUMERIC,
  p_payment_method TEXT,
  p_transaction_ref TEXT,
  p_assigned_trainer TEXT,
  p_admin_notes TEXT,
  p_actor_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_reg public.registrations%ROWTYPE;
  v_plan public.membership_plans%ROWTYPE;
  v_member_id UUID;
  v_member_code TEXT;
  v_membership_id UUID;
  v_expiry_date DATE;
  v_final_amount NUMERIC;
  v_receipt_number TEXT;
BEGIN
  IF NOT public.is_gym_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO v_reg FROM public.registrations WHERE id = p_registration_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration not found';
  END IF;
  IF v_reg.status <> 'Pending Approval' THEN
    RAISE EXCEPTION 'Registration has already been processed';
  END IF;

  SELECT * INTO v_plan FROM public.membership_plans WHERE id = p_plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected membership plan not found';
  END IF;

  v_expiry_date := (p_start_date + (v_plan.duration_months || ' months')::INTERVAL)::DATE;
  v_final_amount := GREATEST(0, p_membership_fee - LEAST(p_membership_fee, GREATEST(0, p_discount)));

  INSERT INTO public.members (
    registration_id, full_name, date_of_birth, age, gender, mobile_number, whatsapp_number,
    email, address, emergency_contact_name, emergency_contact_number, profile_photo_url,
    height_cm, weight_kg, bmi, fitness_goal, previous_gym_experience, experience_duration,
    personal_trainer_required, preferred_workout_time, medical_conditions, previous_injuries,
    assigned_trainer, joining_date, batch, admin_notes
  )
  VALUES (
    v_reg.id, v_reg.full_name, v_reg.date_of_birth, v_reg.age, v_reg.gender, v_reg.mobile_number,
    v_reg.whatsapp_number, v_reg.email, v_reg.address, v_reg.emergency_contact_name,
    v_reg.emergency_contact_number, v_reg.profile_photo_url, v_reg.height_cm, v_reg.weight_kg,
    v_reg.bmi, v_reg.fitness_goal, v_reg.previous_gym_experience, v_reg.experience_duration,
    v_reg.personal_trainer_required, v_reg.preferred_workout_time, v_reg.medical_conditions,
    v_reg.previous_injuries, COALESCE(p_assigned_trainer, ''), p_joining_date, v_reg.batch,
    COALESCE(p_admin_notes, '')
  )
  RETURNING id, member_code INTO v_member_id, v_member_code;

  INSERT INTO public.memberships (
    member_id, plan_id, plan_name, duration_months, start_date, expiry_date,
    base_price, discount, final_amount, status
  )
  VALUES (
    v_member_id, v_plan.id, v_plan.name, v_plan.duration_months, p_start_date, v_expiry_date,
    p_membership_fee, p_discount, v_final_amount, 'Active'
  )
  RETURNING id INTO v_membership_id;

  IF p_initial_payment > 0 THEN
    INSERT INTO public.payments (
      member_id, membership_id, amount, payment_method, transaction_ref,
      payment_date, notes, idempotency_key, created_by
    )
    VALUES (
      v_member_id, v_membership_id, p_initial_payment, p_payment_method,
      COALESCE(p_transaction_ref, ''), p_joining_date, 'Initial membership payment',
      'approve-' || p_registration_id::TEXT, p_actor_email
    )
    RETURNING receipt_number INTO v_receipt_number;
  END IF;

  UPDATE public.registrations
  SET status = 'Approved', approved_member_id = v_member_id
  WHERE id = p_registration_id;

  INSERT INTO public.fitness_progress (member_id, recorded_date, weight_kg, height_cm, bmi, notes)
  VALUES (v_member_id, p_joining_date, v_reg.weight_kg, v_reg.height_cm, v_reg.bmi, 'Initial registration measurement');

  INSERT INTO public.audit_logs (actor_email, action, entity_type, entity_id, summary)
  VALUES (p_actor_email, 'APPROVE_REGISTRATION', 'member', v_member_id::TEXT,
    'Approved ' || v_reg.registration_code || ' -> ' || v_member_code);

  RETURN jsonb_build_object(
    'member_id', v_member_id,
    'member_code', v_member_code,
    'membership_id', v_membership_id,
    'expiry_date', v_expiry_date,
    'receipt_number', v_receipt_number
  );
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fitness_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gym_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Public may only view ACTIVE membership plans (for /register) and non-sensitive gym branding
CREATE POLICY "Public can read active plans"
  ON public.membership_plans FOR SELECT
  USING (is_active = TRUE OR public.is_gym_admin());

CREATE POLICY "Public can read basic gym settings"
  ON public.gym_settings FOR SELECT
  USING (TRUE);

-- Strict admin-only policies for all operational and personal data
CREATE POLICY "Admins manage admin_profiles" ON public.admin_profiles FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage membership_plans" ON public.membership_plans FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage registrations" ON public.registrations FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage members" ON public.members FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage memberships" ON public.memberships FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage payments" ON public.payments FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage attendance" ON public.attendance FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage fitness_progress" ON public.fitness_progress FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins manage notifications" ON public.notifications FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins update gym_settings" ON public.gym_settings FOR ALL USING (public.is_gym_admin());
CREATE POLICY "Admins read audit_logs" ON public.audit_logs FOR SELECT USING (public.is_gym_admin());
CREATE POLICY "Admins insert audit_logs" ON public.audit_logs FOR INSERT WITH CHECK (public.is_gym_admin());

-- Realtime publications for live dashboard updates
ALTER PUBLICATION supabase_realtime ADD TABLE public.registrations;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance;

-- Private storage bucket for member profile photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('member-photos', 'member-photos', FALSE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Admins can view member photos"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'member-photos' AND public.is_gym_admin());

CREATE POLICY "Admins can upload member photos"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'member-photos' AND public.is_gym_admin());
