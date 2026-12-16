/**
 * RYKE broker bridge (read-only). Connects a user's MetaTrader 5 account through MetaApi using the INVESTOR password,
 * then imports positions, pending orders and history into the journal.
 *
 * Handling of secrets:
 *  - the investor password is forwarded once to MetaApi and is never written to the database, logs or the response;
 *  - the MetaApi token lives only in the METAAPI_TOKEN function secret;
 *  - broker_connections can only be written here (service role); trades and closures are written with the caller's own
 *    JWT so row-level security and the audit triggers apply exactly as they do for manual entries.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cleanSymbol, guessCategory, mapTerminal, type MtDeal, type TradeDraft } from './mt5.ts';

const PROVISIONING = 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 200) => reply({ ok: false, error }, status);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const token = () => Deno.env.get('METAAPI_TOKEN') ?? '';
async function meta(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { 'auth-token': token(), 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let json: any = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, json, text };
}
const client = (region: string) => `https://mt-client-api-v1.${region}.agiliumtrade.ai/users/current/accounts`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser();
  if (!u?.user) return fail('Please sign in again.', 401);
  const userId = u.user.id;

  let body: any; try { body = await req.json(); } catch { return fail('Invalid request.', 400); }
  if (!token()) return fail('Broker sync is not switched on for this deployment yet (the MetaApi token has not been set).');
  const accountId = String(body.account_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return fail('Choose a journal account first.');
  const { data: acct } = await db.from('trading_accounts').select('id,currency,name').eq('id', accountId).maybeSingle();
  if (!acct) return fail('That journal account was not found.');

  try {
    if (body.action === 'connect') return await connect(body, admin, userId, acct.id);
    if (body.action === 'sync') return await sync(db, admin, userId, acct.id);
    if (body.action === 'disconnect') return await disconnect(admin, userId, acct.id);
    return fail('Unknown action.', 400);
  } catch (e) {
    console.error('broker error', e instanceof Error ? e.message : 'unknown'); // never log request bodies
    return fail('The broker service did not respond. Please try again in a moment.');
  }
});

async function connect(body: any, admin: any, userId: string, accountId: string) {
  const login = String(body.login ?? '').trim(), password = String(body.password ?? ''), server = String(body.server ?? '').trim();
  if (!/^\d{4,12}$/.test(login)) return fail('The MT5 login is a number, usually 8 digits.');
  if (password.length < 4 || password.length > 100) return fail('Enter the investor (read-only) password.');
  if (server.length < 2 || server.length > 60 || !/^[\w .\-]+$/.test(server)) return fail('Enter the server name exactly as shown in MT5, for example Exness-MT5Real2.');
  const { data: existing } = await admin.from('broker_connections').select('id').eq('account_id', accountId).maybeSingle();
  if (existing) return fail('This account is already connected. Disconnect it first to change the details.');

  const created = await meta(`${PROVISIONING}/users/current/accounts`, {
    method: 'POST', headers: { 'transaction-id': crypto.randomUUID().replace(/-/g, '') },
    body: JSON.stringify({ login, password, server, name: `RYKE ${login}`, platform: 'mt5', magic: 0 }),
  });
  if (!created.ok || !created.json?.id) {
    const msg = String(created.json?.message ?? '');
    if (created.status === 401 || created.status === 403) return fail('The broker service rejected our credentials. Please contact support.');
    if (/limit|quota|subscription|paid/i.test(msg)) return fail('The broker-service plan has reached its account limit.');
    if (/password|auth|login|server/i.test(msg)) return fail('MetaTrader rejected those details. Check the login, the investor password and the server name.');
    return fail('Could not start the connection. Check the details and try again.');
  }
  const providerId: string = created.json.id;
  const cleanup = () => meta(`${PROVISIONING}/users/current/accounts/${providerId}`, { method: 'DELETE' }).catch(() => null);
  await meta(`${PROVISIONING}/users/current/accounts/${providerId}/deploy`, { method: 'POST' });

  let region = 'new-york', info: any = null;
  for (let i = 0; i < 16 && !info; i++) {
    await sleep(2500);
    const acc = await meta(`${PROVISIONING}/users/current/accounts/${providerId}`);
    if (acc.json?.region) region = acc.json.region;
    if (acc.json?.state === 'DEPLOYED') {
      const r = await meta(`${client(region)}/${providerId}/account-information`);
      if (r.ok && r.json?.login) info = r.json;
    }
  }
  if (!info) { await cleanup(); return fail('Could not sign in to MetaTrader. Check the login, the investor password and the server name.'); }
  // Only a read-only (investor) password is acceptable. A trading password would let this service place orders.
  if (info.tradeAllowed === true) { await cleanup(); return fail('That looks like your trading password. Use the INVESTOR (read-only) password instead.'); }

  const { error } = await admin.from('broker_connections').insert({
    user_id: userId, account_id: accountId, provider: 'metaapi', platform: 'mt5', login_hint: `•••${login.slice(-3)}`, server,
    provider_account_id: providerId, region, status: 'connected', balance: info.balance ?? null, equity: info.equity ?? null,
  });
  if (error) { await cleanup(); return fail('Could not save the connection.'); }
  return reply({ ok: true, broker: info.broker ?? null, currency: info.currency ?? null });
}

async function disconnect(admin: any, userId: string, accountId: string) {
  const { data: c } = await admin.from('broker_connections').select('id,provider_account_id').eq('account_id', accountId).eq('user_id', userId).maybeSingle();
  if (!c) return reply({ ok: true });
  const del = await meta(`${PROVISIONING}/users/current/accounts/${c.provider_account_id}`, { method: 'DELETE' });
  if (!del.ok && del.status !== 404) return fail('Could not remove the connection at the broker service. Please try again.');
  await admin.from('broker_connections').delete().eq('id', c.id).eq('user_id', userId);
  return reply({ ok: true });
}

async function sync(db: any, admin: any, userId: string, accountId: string) {
  const { data: c } = await admin.from('broker_connections').select('*').eq('account_id', accountId).eq('user_id', userId).maybeSingle();
  if (!c) return fail('This account is not connected to a broker.');
  const base = `${client(c.region)}/${c.provider_account_id}`;
  const note = (patch: Record<string, unknown>) => admin.from('broker_connections').update(patch).eq('id', c.id);

  const [info, pos, ord] = await Promise.all([meta(`${base}/account-information`), meta(`${base}/positions`), meta(`${base}/orders`)]);
  if (!info.ok || !pos.ok || !ord.ok) {
    await note({ status: 'error', last_error: 'The broker connection is not responding right now.' });
    return fail('The broker connection is not responding right now. It will retry automatically.');
  }
  // Fetch history: a year on the first run, then a week of overlap so late-arriving deals are never missed.
  const end = new Date(), start = new Date(c.last_synced_at ? new Date(c.last_synced_at).getTime() - 7 * 864e5 : end.getTime() - 365 * 864e5);
  const deals: MtDeal[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const r = await meta(`${base}/history-deals/time/${encodeURIComponent(start.toISOString())}/${encodeURIComponent(end.toISOString())}?offset=${offset}&limit=1000`);
    if (!r.ok) { await note({ status: 'error', last_error: 'Could not read the deal history.' }); return fail('Could not read the deal history. It will retry automatically.'); }
    const page: MtDeal[] = Array.isArray(r.json) ? r.json : (r.json?.historyDeals ?? []);
    deals.push(...page);
    if (page.length < 1000) break;
  }

  const mapped = mapTerminal(deals, pos.json ?? [], ord.json ?? []);
  const drafts = mapped.trades.map((t) => ({ ...t, symbol: cleanSymbol(t.symbol) }));

  const { data: instruments } = await db.from('instruments').select('id,symbol');
  const inst = new Map<string, string>((instruments ?? []).map((i: any) => [i.symbol, i.id]));
  for (const sym of new Set(drafts.map((d) => d.symbol))) {
    if (inst.has(sym)) continue;
    const { data, error } = await db.from('instruments').insert({ symbol: sym, category: guessCategory(sym) }).select('id').single();
    if (!error && data) inst.set(sym, data.id);
  }
  const { data: known } = await db.from('trades').select('id,external_id,status,stop_loss,take_profit').eq('account_id', accountId).eq('external_source', 'mt5');
  const byExt = new Map<string, any>((known ?? []).map((t: any) => [t.external_id, t]));
  const { data: cl } = await db.from('trade_closures').select('external_id').not('external_id', 'is', null);
  const seen = new Set<string>((cl ?? []).map((x: any) => x.external_id));
  const now = new Date().toISOString();
  let imported = 0, failed = 0;

  const addClosures = async (tradeId: string, closures: TradeDraft['closures']) => {
    for (const k of closures) {
      if (seen.has(k.externalId)) continue;
      const { error } = await db.from('trade_closures').insert({
        trade_id: tradeId, quantity: k.quantity, exit_price: k.exitPrice, closed_at: k.closedAt, pnl_input_mode: 'gross', gross_pnl: k.gross,
        commission: k.commission, swap: k.swap, close_method: k.method, close_reason: 'other', external_id: k.externalId,
      });
      if (error) failed++; else { seen.add(k.externalId); imported++; }
    }
  };

  for (const d of drafts) {
    const instrumentId = inst.get(d.symbol);
    if (!instrumentId) { failed++; continue; }
    const ex = byExt.get(d.externalId);
    if (!ex) {
      const { data, error } = await db.from('trades').insert({
        account_id: accountId, instrument_id: instrumentId, direction: d.direction, broker: info.json?.broker ? String(info.json.broker).slice(0, 80) : null,
        opened_at: d.openedAt, timezone: 'UTC', entry_price: d.entry, quantity: d.quantity, stop_loss: d.stop, take_profit: d.target,
        order_type: d.orderType, status: d.status, unrealised_pnl: d.unrealised, unrealised_at: d.unrealised ? now : null,
        external_source: 'mt5', external_id: d.externalId,
      }).select('id').single();
      if (error || !data) { failed++; continue; }
      imported++;
      await addClosures(data.id, d.closures);
      continue;
    }
    if (ex.status === 'pending' && d.status === 'open') {
      await db.from('trades').update({ status: 'open', entry_price: d.entry, opened_at: d.openedAt, quantity: d.quantity }).eq('id', ex.id);
    }
    if (d.status === 'open' && d.unrealised !== null) await db.from('trades').update({ unrealised_pnl: d.unrealised, unrealised_at: now }).eq('id', ex.id);
    // The user's own stop and target always win; the broker's are used only to fill a blank.
    const fill: Record<string, string> = {};
    if (!ex.stop_loss && d.stop) fill.stop_loss = d.stop;
    if (!ex.take_profit && d.target) fill.take_profit = d.target;
    if (Object.keys(fill).length) await db.from('trades').update(fill).eq('id', ex.id);
    await addClosures(ex.id, d.closures);
  }
  for (const o of mapped.orphans) {
    const ex = byExt.get(o.positionId);
    if (ex) await addClosures(ex.id, o.closures);
  }
  // A pending order that is no longer pending and never became a position was cancelled or expired at the broker.
  const live = new Set(drafts.map((d) => d.externalId));
  for (const t of known ?? []) if (t.status === 'pending' && !live.has(t.external_id)) await db.from('trades').update({ status: 'cancelled' }).eq('id', t.id);

  await note({
    status: 'connected', last_error: null, last_synced_at: now, balance: info.json?.balance ?? null, equity: info.json?.equity ?? null,
    imported_trades: (c.imported_trades ?? 0) + imported,
  });
  return reply({ ok: true, imported, failed, skipped: mapped.skipped.length, balance: info.json?.balance ?? null, equity: info.json?.equity ?? null });
}
