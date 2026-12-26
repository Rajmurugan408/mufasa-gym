// ============================================================================
// MUFSA GYM - Supabase Edge Function: whatsapp-webhook
// Verifies Meta webhook GET challenge and POST X-Hub-Signature-256 HMAC.
// Processes real delivery/read statuses and inbound STOP/START opt-out messages.
// ============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i++) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

async function verifySignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !header.startsWith('sha256=') || !secret) return false;
  const provided = header.slice(7).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(provided)) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const computed = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return timingSafeEqualHex(provided, computed);
}

const RANK: Record<string, number> = {
  cancelled: -1,
  failed: 0,
  pending: 1,
  scheduled: 2,
  sent: 3,
  delivered: 4,
  read: 5,
};

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // Meta Webhook Verification Challenge (GET)
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const verifyToken = Deno.env.get('WHATSAPP_WEBHOOK_VERIFY_TOKEN') || '';

    if (mode === 'subscribe' && token && verifyToken && token === verifyToken && challenge) {
      return new Response(challenge, { status: 200 });
    }
    return new Response('Forbidden', { status: 403 });
  }

  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const appSecret = Deno.env.get('META_APP_SECRET') || '';
  const rawBody = await req.text();
  const signature = req.headers.get('x-hub-signature-256');

  if (!appSecret || !(await verifySignature(rawBody, signature, appSecret))) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const supabase = createClient(supabaseUrl, serviceKey);

  try {
    const payload = JSON.parse(rawBody);
    const entries = Array.isArray(payload.entry) ? payload.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};

        // 1. Real delivery / read / failed status updates
        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const st of statuses) {
          const wamid = String(st.id || '');
          const incoming = String(st.status || '').toLowerCase();
          if (!wamid || !['sent', 'delivered', 'read', 'failed'].includes(incoming)) continue;

          const { data: log } = await supabase
            .from('whatsapp_message_logs')
            .select('id, queue_id, delivery_status')
            .eq('wamid', wamid)
            .maybeSingle();
          if (!log) continue;

          const currentStatus = String(log.delivery_status || 'pending');
          const nextStatus =
            incoming === 'failed'
              ? currentStatus === 'delivered' || currentStatus === 'read'
                ? currentStatus
                : 'failed'
              : (RANK[incoming] ?? 0) >= (RANK[currentStatus] ?? 0)
                ? incoming
                : currentStatus;

          const ts = st.timestamp
            ? new Date(Number(st.timestamp) * 1000).toISOString()
            : new Date().toISOString();

          const updates: Record<string, unknown> = { delivery_status: nextStatus };
          if (incoming === 'sent') updates.sent_at = ts;
          if (incoming === 'delivered') updates.delivered_at = ts;
          if (incoming === 'read') {
            updates.read_at = ts;
            updates.read_status = 'Read';
          }
          if (incoming === 'failed') {
            updates.failed_at = ts;
            const err = Array.isArray(st.errors) ? st.errors[0] : null;
            updates.failure_reason = String(err?.message || err?.title || 'Delivery failed');
            updates.meta_error_code = String(err?.code || '');
          }

          await supabase.from('whatsapp_message_logs').update(updates).eq('id', log.id);
          if (log.queue_id) {
            await supabase
              .from('whatsapp_message_queue')
              .update({ status: nextStatus })
              .eq('id', log.queue_id);
          }
        }

        // 2. Inbound STOP / START opt-out & opt-in handling
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const msg of messages) {
          const fromDigits = String(msg.from || '').replace(/\D/g, '');
          const text = String(msg.text?.body || '').trim().toLowerCase();
          if (!fromDigits || !text) continue;
          const e164 = `+${fromDigits}`;
          const nowIso = new Date().toISOString();

          if (['stop', 'unsubscribe', 'opt out', 'optout', 'cancel', 'end'].includes(text)) {
            await supabase
              .from('whatsapp_consents')
              .update({
                opted_out: true,
                opted_out_at: nowIso,
                opt_out_reason: `Inbound keyword: ${text.toUpperCase()}`,
                source: 'webhook',
              })
              .eq('whatsapp_number_e164', e164);

            await supabase
              .from('members')
              .update({ whatsapp_opted_out: true, whatsapp_opted_out_at: nowIso })
              .eq('whatsapp_number_e164', e164);

            await supabase
              .from('whatsapp_message_queue')
              .update({ status: 'cancelled', last_error: 'Customer opted out via WhatsApp' })
              .eq('recipient_e164', e164)
              .in('status', ['pending', 'scheduled']);
          } else if (['start', 'subscribe', 'opt in', 'optin', 'unstop'].includes(text)) {
            await supabase
              .from('whatsapp_consents')
              .update({
                consent_status: true,
                consent_at: nowIso,
                opted_out: false,
                opted_out_at: null,
                opt_out_reason: '',
                source: 'webhook',
              })
              .eq('whatsapp_number_e164', e164);

            await supabase
              .from('members')
              .update({ whatsapp_opt_in: true, whatsapp_opted_out: false, whatsapp_opted_out_at: null })
              .eq('whatsapp_number_e164', e164);
          }
        }
      }
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
