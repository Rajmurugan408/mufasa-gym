// Supabase Edge Function: submit-registration
// Deploy via: supabase functions deploy submit-registration
// Accepts public customer self-registration without exposing existing records.
// Uses SUPABASE_SERVICE_ROLE_KEY strictly on the server runtime.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ipWindow = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipWindow.get(ip);
  if (!entry || now > entry.resetAt) {
    ipWindow.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return new Response(JSON.stringify({ error: 'Too many submissions. Please try again shortly.' }), {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json();
    if (body.website) {
      return new Response(JSON.stringify({ error: 'Spam check triggered' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const mobile = String(body.mobileNumber || '').replace(/\D/g, '').replace(/^91/, '').replace(/^0/, '');
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return new Response(JSON.stringify({ error: 'Valid 10-digit Indian mobile number required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!body.privacyConsent || !body.termsAccepted) {
      return new Response(JSON.stringify({ error: 'Privacy consent and terms acceptance are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(supabaseUrl, serviceKey);

    // Check duplicate pending registration or active member
    const { data: existingPending } = await supabase
      .from('registrations')
      .select('id')
      .eq('mobile_number', mobile)
      .eq('status', 'Pending Approval')
      .maybeSingle();

    if (existingPending) {
      return new Response(
        JSON.stringify({ error: 'A pending registration already exists for this mobile number.' }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const { data: plan } = await supabase
      .from('membership_plans')
      .select('id, name')
      .eq('id', body.preferredPlanId)
      .eq('is_active', true)
      .maybeSingle();

    if (!plan) {
      return new Response(JSON.stringify({ error: 'Selected membership plan is unavailable.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: inserted, error } = await supabase
      .from('registrations')
      .insert({
        full_name: String(body.fullName || '').trim(),
        date_of_birth: body.dateOfBirth,
        age: Number(body.age),
        gender: body.gender,
        mobile_number: mobile,
        whatsapp_number: String(body.whatsappNumber || mobile).replace(/\D/g, '').replace(/^91/, '').replace(/^0/, ''),
        email: String(body.email || '').trim(),
        address: String(body.address || '').trim(),
        emergency_contact_name: String(body.emergencyContactName || '').trim(),
        emergency_contact_number: String(body.emergencyContactNumber || '').replace(/\D/g, '').replace(/^91/, '').replace(/^0/, ''),
        height_cm: Number(body.heightCm),
        weight_kg: Number(body.weightKg),
        bmi: body.bmi ?? null,
        fitness_goal: body.fitnessGoal,
        previous_gym_experience: Boolean(body.previousGymExperience),
        experience_duration: String(body.experienceDuration || ''),
        personal_trainer_required: Boolean(body.personalTrainerRequired),
        preferred_workout_time: String(body.preferredWorkoutTime || ''),
        medical_conditions: String(body.medicalConditions || ''),
        previous_injuries: String(body.previousInjuries || ''),
        preferred_joining_date: body.preferredJoiningDate,
        preferred_plan_id: plan.id,
        preferred_plan_name: plan.name,
        batch: body.batch,
        additional_notes: String(body.additionalNotes || ''),
        privacy_consent: true,
        terms_accepted: true,
        status: 'Pending Approval',
      })
      .select('registration_code, submitted_at')
      .single();

    if (error) {
      return new Response(JSON.stringify({ error: 'Unable to save registration right now.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    await supabase.from('notifications').insert({
      type: 'registration',
      title: 'New Customer Registration',
      message: `${inserted.registration_code} submitted by ${String(body.fullName || '').trim()}.`,
      reference_id: inserted.registration_code,
    });

    return new Response(
      JSON.stringify({
        registrationCode: inserted.registration_code,
        submittedAt: inserted.submitted_at,
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request payload.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
