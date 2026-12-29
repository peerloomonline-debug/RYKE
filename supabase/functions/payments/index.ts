/**
 * RYKE payments (Paystack). Three entry points on one function:
 *  - POST {action:'checkout', plan, interval}  (signed-in user)  -> Paystack payment page URL
 *  - POST {action:'verify', reference}         (signed-in user)  -> confirms a payment and activates the plan
 *  - POST {action:'sync'}                      (signed-in user)  -> confirms this user's unfinished checkouts (no webhook needed)
 *  - POST from Paystack with x-paystack-signature (webhook, optional) -> activates the plan on charge.success
 * The price is always taken from the server table, never from the browser. The secret key lives only in the
 * PAYSTACK_SECRET_KEY function secret. No card data ever reaches RYKE; Paystack hosts the payment page.
 * A payment is applied exactly once (payments.reference is the primary key).
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { amountMinor, nextPeriodEnd, type Interval, type PlanId } from './pricing.ts';

// deno-lint-ignore-file no-explicit-any
const ORIGIN = 'https://ryke.vercel.app';
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 200) => reply({ ok: false, error }, status);
const secret = () => (Deno.env.get('PAYSTACK_SECRET_KEY') ?? '').trim().replace(/^Bearer\s+/i, '').replace(/^["']|["']$/g, '').trim();
/** Shape of the key only (never the value), to help the owner spot a wrong key. */
const keyShape = () => { const k = secret(); return `${k.slice(0, 8)}… (${k.length} characters)`; };
const CURRENCY = (Deno.env.get('PAYSTACK_CURRENCY') ?? 'USD').toUpperCase();
const PLANS = ['starter', 'pro', 'elite'], INTERVALS = ['monthly', 'yearly'];

async function paystack(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.paystack.co${path}`, { ...init, signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  let json: any = null; try { json = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok && json?.status === true, json };
}

async function hmacHex(key: string, data: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const safeEqual = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

/** Applies one verified successful transaction. Returns false when the data does not match what we expect. */
async function activate(admin: any, tx: any): Promise<boolean> {
  const md = tx?.metadata ?? {};
  const plan = String(md.plan), interval = String(md.interval), userId = String(md.user_id ?? '');
  if (tx?.status !== 'success' || !PLANS.includes(plan) || !INTERVALS.includes(interval) || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const expected = amountMinor(plan as PlanId, interval as Interval);
  if (!expected || Number(tx.amount) !== expected || String(tx.currency).toUpperCase() !== CURRENCY) return false;
  const reference = String(tx.reference);
  const { error: dup } = await admin.from('payments').insert({ reference, user_id: userId, plan, billing_interval: interval, amount_minor: expected, currency: CURRENCY });
  if (dup) return dup.code === '23505'; // already applied: success, but do not extend twice
  const { data: cur } = await admin.from('subscriptions').select('current_period_end,status').eq('user_id', userId).maybeSingle();
  const end = nextPeriodEnd(interval as Interval, cur?.status === 'active' ? cur.current_period_end : null);
  const { error } = await admin.from('subscriptions').upsert({ user_id: userId, plan, billing_interval: interval, status: 'active', current_period_end: end.toISOString(), provider: 'paystack', provider_ref: reference, updated_at: new Date().toISOString() });
  if (error) { await admin.from('payments').delete().eq('reference', reference); return false; } // let Paystack retry the webhook
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const admin = createClient(url, service, { auth: { persistSession: false } });
  if (!secret()) return fail('Payments are not switched on yet.');

  const sig = req.headers.get('x-paystack-signature');
  if (sig) { // ---- webhook
    const raw = await req.text();
    if (!safeEqual(await hmacHex(secret(), raw), sig)) return new Response('invalid signature', { status: 401 });
    let evt: any; try { evt = JSON.parse(raw); } catch { return new Response('bad json', { status: 400 }); }
    if (evt?.event === 'charge.success') {
      const ok = await activate(admin, evt.data);
      if (ok) await admin.from('pending_checkouts').delete().eq('reference', String(evt.data?.reference));
      if (!ok) { console.error('webhook: payment not applied', String(evt?.data?.reference)); return new Response('retry', { status: 500 }); }
    }
    return new Response('ok');
  }

  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser();
  if (!u?.user?.email) return fail('Please sign in again.', 401);
  let body: any; try { body = await req.json(); } catch { return fail('Invalid request.', 400); }

  try {
    if (body.action === 'checkout') {
      const plan = String(body.plan), interval = String(body.interval);
      if (!PLANS.includes(plan) || !INTERVALS.includes(interval)) return fail('Choose a plan first.');
      const amount = amountMinor(plan as PlanId, interval as Interval)!;
      const reference = `ryke_${crypto.randomUUID().replaceAll('-', '')}`;
      const r = await paystack('/transaction/initialize', { method: 'POST', body: JSON.stringify({ email: u.user.email, amount, currency: CURRENCY, reference, callback_url: `${ORIGIN}/plans`, metadata: { user_id: u.user.id, plan, interval } }) });
      if (!r.ok) { console.error('paystack init failed', String(r.json?.message)); const m = String(r.json?.message ?? ''); return fail(`Paystack could not start the payment${m ? `: ${m.slice(0, 160)}` : '.'}${/invalid key/i.test(m) ? ` The key this app received starts ${keyShape()}. A live secret key starts sk_live_ and is about 40 characters.` : ''}`); }
      await admin.from('pending_checkouts').insert({ reference, user_id: u.user.id, plan, billing_interval: interval });
      return reply({ ok: true, url: r.json.data.authorization_url, reference });
    }
    if (body.action === 'verify') {
      const reference = String(body.reference ?? '');
      if (!/^ryke_[0-9a-f]{32}$/.test(reference)) return fail('Unknown payment reference.');
      const r = await paystack(`/transaction/verify/${reference}`);
      if (!r.ok) return fail('Could not confirm the payment with Paystack yet. Try again in a moment.');
      if (r.json.data?.metadata?.user_id !== u.user.id) return fail('That payment belongs to another account.', 403);
      if (r.json.data?.status !== 'success') return reply({ ok: true, status: String(r.json.data?.status ?? 'unknown') });
      const done = await activate(admin, r.json.data);
      if (done) await admin.from('pending_checkouts').delete().eq('reference', reference);
      return done ? reply({ ok: true, status: 'success' }) : fail('The payment did not match the plan price, so it was not applied. Contact support.');
    }
    if (body.action === 'sync') {
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
      await admin.from('pending_checkouts').delete().eq('user_id', u.user.id).lt('created_at', since);
      const { data: pend } = await admin.from('pending_checkouts').select('reference').eq('user_id', u.user.id).limit(10);
      let activated = 0;
      for (const p of pend ?? []) {
        const r = await paystack(`/transaction/verify/${p.reference}`);
        if (!r.ok || r.json.data?.metadata?.user_id !== u.user.id || r.json.data?.status !== 'success') continue;
        if (await activate(admin, r.json.data)) { activated++; await admin.from('pending_checkouts').delete().eq('reference', p.reference); }
      }
      return reply({ ok: true, activated });
    }
    return fail('Unknown action.', 400);
  } catch (e) {
    console.error('payments error', e instanceof Error ? e.message : 'unknown');
    return fail('The payment service did not respond. Please try again.');
  }
});
