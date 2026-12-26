// ============================================================================
// MUFSA GYM - Supabase Edge Function: process-whatsapp-queue
// Invoked by Supabase Cron (pg_cron) every 5 minutes or Vercel Cron.
// Re-checks live payment balance, renewal state, consent & opt-out status
// before calling the official Meta WhatsApp Business Cloud API.
// Runs independently even when no owner browser window is open.
// ============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function getISTNow() {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return { dateStr, timeStr };
}

Deno.serve(async (req: Request) => {
  const expectedSecret = Deno.env.get('CRON_SECRET') || '';
  if (expectedSecret) {
    const auth = req.headers.get('authorization') || '';
    if (auth !== `Bearer ${expectedSecret}`) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN') || '';
  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';

  if (!accessToken || !phoneNumberId) {
    return new Response(
      JSON.stringify({
        ok: false,
        reason: 'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID secrets.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: settings } = await supabase
    .from('whatsapp_settings')
    .select('*')
    .eq('id', 'default')
    .maybeSingle();

  if (!settings || !settings.automation_enabled) {
    return new Response(JSON.stringify({ ok: true, skipped: 'Automation is paused.' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { dateStr } = getISTNow();
  const nowIso = new Date().toISOString();

  // Fetch due queue items
  const { data: queueItems } = await supabase
    .from('whatsapp_message_queue')
    .select('*')
    .in('status', ['pending', 'scheduled'])
    .lte('scheduled_for', nowIso)
    .order('scheduled_for', { ascending: true })
    .limit(50);

  let sent = 0;
  let cancelled = 0;
  let failed = 0;

  for (const item of queueItems || []) {
    if (item.next_attempt_at && item.next_attempt_at > nowIso) continue;

    // Live safety recheck for non-test messages
    if (item.message_type !== 'test' && item.member_id) {
      const { data: member } = await supabase
        .from('members')
        .select('id, is_archived, whatsapp_opt_in, whatsapp_opted_out')
        .eq('id', item.member_id)
        .maybeSingle();

      if (!member || member.is_archived || !member.whatsapp_opt_in || member.whatsapp_opted_out) {
        await supabase
          .from('whatsapp_message_queue')
          .update({ status: 'cancelled', last_error: 'Member archived or consent withdrawn.' })
          .eq('id', item.id);
        cancelled++;
        continue;
      }

      if (item.message_type === 'fees_reminder' && item.membership_id) {
        const { data: ms } = await supabase
          .from('memberships')
          .select('id, status, final_amount')
          .eq('id', item.membership_id)
          .maybeSingle();
        const { data: pays } = await supabase
          .from('payments')
          .select('amount')
          .eq('membership_id', item.membership_id);
        const totalPaid = (pays || []).reduce((s: number, p: { amount: number }) => s + Number(p.amount), 0);
        const balance = Math.max(0, Number(ms?.final_amount || 0) - totalPaid);

        if (!ms || ms.status !== 'Active' || balance <= 0.01) {
          await supabase
            .from('whatsapp_message_queue')
            .update({ status: 'cancelled', last_error: 'Balance already paid or membership renewed.' })
            .eq('id', item.id);
          cancelled++;
          continue;
        }
      }
    }

    const toDigits = String(item.recipient_e164 || '').replace(/\D/g, '');
    const params = Array.isArray(item.meta_parameter_values)
      ? item.meta_parameter_values.map((v: unknown) => ({ type: 'text', text: String(v ?? '—') }))
      : [];

    const metaRes = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'template',
        template: {
          name: item.template_name,
          language: { code: 'en' },
          components: params.length ? [{ type: 'body', parameters: params }] : [],
        },
      }),
    });

    const json = await metaRes.json().catch(() => ({}));
    const attempts = Number(item.attempts || 0) + 1;

    if (metaRes.ok && json?.messages?.[0]?.id) {
      const wamid = String(json.messages[0].id);
      await supabase
        .from('whatsapp_message_queue')
        .update({ status: 'sent', attempts, last_error: '' })
        .eq('id', item.id);
      await supabase.from('whatsapp_message_logs').insert({
        queue_id: item.id,
        dedupe_key: item.dedupe_key,
        wamid,
        message_type: item.message_type,
        member_id: item.member_id,
        member_code: item.member_code,
        customer_name: item.customer_name,
        membership_id: item.membership_id,
        recipient_e164: item.recipient_e164,
        template_name: item.template_name,
        message_preview: item.rendered_body,
        scheduled_date: item.due_date || dateStr,
        sent_at: nowIso,
        delivery_status: 'sent',
        attempts,
      });
      sent++;
    } else {
      const errCode = String(json?.error?.code || metaRes.status);
      const errMsg = String(json?.error?.message || 'Meta Cloud API rejected message');
      const isFinal = attempts >= Number(item.max_attempts || 3) || errCode === '190';
      const backoffMs = errCode === '130429' || metaRes.status === 429 ? 15 * 60_000 : 5 * 60_000;

      if (errCode === '190') {
        await supabase
          .from('whatsapp_connections')
          .update({ status: 'token_expired', last_error: errMsg })
          .eq('id', 'default');
      }

      await supabase
        .from('whatsapp_message_queue')
        .update({
          status: isFinal ? 'failed' : 'pending',
          attempts,
          last_error: errMsg,
          next_attempt_at: isFinal ? null : new Date(Date.now() + backoffMs).toISOString(),
        })
        .eq('id', item.id);

      await supabase.from('whatsapp_message_logs').insert({
        queue_id: item.id,
        dedupe_key: item.dedupe_key,
        message_type: item.message_type,
        member_id: item.member_id,
        member_code: item.member_code,
        customer_name: item.customer_name,
        membership_id: item.membership_id,
        recipient_e164: item.recipient_e164,
        template_name: item.template_name,
        message_preview: item.rendered_body,
        scheduled_date: item.due_date || dateStr,
        failed_at: nowIso,
        delivery_status: 'failed',
        failure_reason: errMsg,
        meta_error_code: errCode,
        attempts,
      });
      failed++;
    }
  }

  return new Response(JSON.stringify({ ok: true, sent, cancelled, failed }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
