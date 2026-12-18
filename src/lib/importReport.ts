import { supabase, run } from '../data/supabase';
import { guessCategory } from '../../supabase/functions/broker/mt5';
import type { ReportTrade } from './mt5report';

export interface ImportResult { imported: number; duplicates: number; failed: number }

const CHUNK = 100;

/**
 * Writes parsed report positions with the signed-in user's own session, so row-level security applies exactly as it does
 * for a trade typed by hand. Safe to run twice: positions already in the journal are skipped, never doubled.
 */
export async function importReport(accountId: string, trades: ReportTrade[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const res: ImportResult = { imported: 0, duplicates: 0, failed: 0 };
  const known = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const page = await run(supabase.from('trades').select('external_id').eq('external_source', 'mt5').range(from, from + 999));
    for (const t of (page ?? []) as { external_id: string }[]) known.add(t.external_id);
    if ((page ?? []).length < 1000) break;
  }
  const fresh = trades.filter((t) => !known.has(t.externalId));
  res.duplicates = trades.length - fresh.length;
  if (!fresh.length) return res;

  const instruments = new Map<string, string>(((await run(supabase.from('instruments').select('id,symbol'))) ?? []).map((i: { id: string; symbol: string }) => [i.symbol, i.id]));
  for (const symbol of new Set(fresh.map((t) => t.symbol))) {
    if (instruments.has(symbol)) continue;
    const { data, error } = await supabase.from('instruments').insert({ symbol, category: guessCategory(symbol) }).select('id').single();
    if (!error && data) instruments.set(symbol, data.id as string);
  }

  let done = 0;
  const tick = (n: number) => { done += n; onProgress?.(done, fresh.length); };
  const rowOf = (t: ReportTrade) => ({
    account_id: accountId, instrument_id: instruments.get(t.symbol), direction: t.direction, opened_at: t.openedAt, timezone: 'UTC',
    entry_price: t.entry, quantity: t.quantity, stop_loss: t.stop, take_profit: t.target, order_type: 'market', status: 'open',
    external_source: 'mt5', external_id: t.externalId,
  });
  const closureOf = (tradeId: string, t: ReportTrade) => t.closures.map((k) => ({
    trade_id: tradeId, quantity: k.quantity, exit_price: k.exitPrice, closed_at: k.closedAt, pnl_input_mode: 'gross', gross_pnl: k.gross,
    commission: k.commission, swap: k.swap, close_method: k.method, close_reason: 'other', external_id: k.externalId,
  }));

  const usable = fresh.filter((t) => instruments.has(t.symbol));
  res.failed += fresh.length - usable.length;
  tick(fresh.length - usable.length);

  for (let i = 0; i < usable.length; i += CHUNK) {
    const chunk = usable.slice(i, i + CHUNK);
    // One request per chunk is fast; if anything in it is rejected, retry row by row so one bad row cannot sink the rest.
    let ids: Map<string, string> | null = null;
    const bulk = await supabase.from('trades').insert(chunk.map(rowOf)).select('id,external_id');
    if (!bulk.error && bulk.data) ids = new Map((bulk.data as { id: string; external_id: string }[]).map((r) => [r.external_id, r.id]));
    for (const t of chunk) {
      let tradeId = ids?.get(t.externalId);
      if (!tradeId) {
        const one = await supabase.from('trades').insert(rowOf(t)).select('id').single();
        if (one.error || !one.data) { res.failed++; tick(1); continue; }
        tradeId = one.data.id as string;
      }
      const c = await supabase.from('trade_closures').insert(closureOf(tradeId, t));
      if (c.error) {
        // A trade left open with no closure would be wrong in every statistic, so remove it and report it as failed.
        await supabase.from('trades').delete().eq('id', tradeId);
        res.failed++;
      } else res.imported++;
      tick(1);
    }
  }
  return res;
}
