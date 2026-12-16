/**
 * Pure mapping from MetaApi MetaTrader records to RYKE trade drafts. No network, no database: easy to test.
 * Money stays as strings so nothing is rounded through floating point on the way into NUMERIC columns.
 */
export interface MtDeal { id: string; type: string; entryType?: string; positionId?: string; symbol?: string; volume?: number; price?: number; profit?: number; commission?: number; swap?: number; time: string; reason?: string }
export interface MtPosition { id: string; type: string; symbol: string; time: string; openPrice: number; volume: number; stopLoss?: number; takeProfit?: number; unrealizedProfit?: number }
export interface MtOrder { id: string; type: string; state?: string; symbol: string; time: string; openPrice?: number; volume: number; stopLoss?: number; takeProfit?: number }

export interface ClosureDraft { externalId: string; quantity: string; exitPrice: string; closedAt: string; gross: string; commission: string; swap: string; method: 'take_profit' | 'stop_loss' | 'manual' }
export interface TradeDraft {
  externalId: string; symbol: string; direction: 'buy' | 'sell'; orderType: 'market' | 'limit' | 'stop'; status: 'pending' | 'open';
  openedAt: string; entry: string; quantity: string; stop: string | null; target: string | null; unrealised: string | null; closures: ClosureDraft[];
}
export interface Mapped { trades: TradeDraft[]; skipped: { id: string; why: string }[]; orphans: { positionId: string; closures: ClosureDraft[] }[] }

/** Plain decimal text, never exponent notation. */
export const dec = (n: number, places = 10): string => {
  if (!Number.isFinite(n)) return '0';
  const s = n.toFixed(places);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};
const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const isBuy = (t: string) => t.endsWith('_BUY') || t.includes('_BUY_');

/** Stop must sit on the loss side of the entry and target on the profit side, or the database rejects the row. */
const validSide = (dir: 'buy' | 'sell', entry: number, stop?: number, target?: number) => ({
  stop: stop && stop > 0 && (dir === 'buy' ? stop < entry : stop > entry) ? dec(stop) : null,
  target: target && target > 0 && (dir === 'buy' ? target > entry : target < entry) ? dec(target) : null,
});

export function mapTerminal(deals: MtDeal[], positions: MtPosition[], orders: MtOrder[]): Mapped {
  const skipped: Mapped['skipped'] = [];
  const orphans: Mapped['orphans'] = [];
  const open = new Map(positions.map((p) => [p.id, p]));
  const byPos = new Map<string, MtDeal[]>();
  for (const d of deals) {
    if (!d.positionId || !/^DEAL_TYPE_(BUY|SELL)$/.test(d.type)) continue; // balance, credit, bonus and similar
    byPos.set(d.positionId, [...(byPos.get(d.positionId) ?? []), d]);
  }
  const trades: TradeDraft[] = [];

  for (const [pid, list] of byPos) {
    list.sort((a, b) => a.time.localeCompare(b.time));
    const ins = list.filter((d) => d.entryType === 'DEAL_ENTRY_IN');
    const outs = list.filter((d) => d.entryType === 'DEAL_ENTRY_OUT' || d.entryType === 'DEAL_ENTRY_OUT_BY' || d.entryType === 'DEAL_ENTRY_INOUT');
    const live = open.get(pid);
    const buildClosures = (cap: number, entryCharges: number) => {
      let remaining = cap;
      const out: ClosureDraft[] = [];
      outs.forEach((d, i) => {
        const v = Math.min(num(d.volume), remaining);
        if (v <= 0 || !d.price) return;
        remaining -= v;
        // MetaTrader reports charges as negative numbers; RYKE stores charges as positive costs and credits as negative swap.
        let commission = -(num(d.commission) + (i === 0 ? entryCharges : 0)), swap = -num(d.swap);
        if (commission < 0) { swap += commission; commission = 0; }
        out.push({
          externalId: d.id, quantity: dec(v, 8), exitPrice: dec(d.price), closedAt: d.time, gross: dec(num(d.profit), 4), commission: dec(commission, 4), swap: dec(swap, 4),
          method: d.reason === 'DEAL_REASON_SL' ? 'stop_loss' : d.reason === 'DEAL_REASON_TP' ? 'take_profit' : 'manual',
        });
      });
      return out;
    };
    if (!ins.length) {
      if (live) continue; // handled below from the open-position record
      // Opened before this fetch window: the caller attaches these closures to the trade it already holds.
      orphans.push({ positionId: pid, closures: buildClosures(Infinity, 0) });
      continue;
    }
    const qty = ins.reduce((s, d) => s + num(d.volume), 0);
    if (qty <= 0) { skipped.push({ id: pid, why: 'no volume' }); continue; }
    const entry = ins.reduce((s, d) => s + num(d.price) * num(d.volume), 0) / qty;
    const dir: 'buy' | 'sell' = isBuy(ins[0].type) ? 'buy' : 'sell';
    const closures = buildClosures(qty, ins.reduce((s, d) => s + num(d.commission), 0));
    const sides = validSide(dir, entry, live?.stopLoss, live?.takeProfit);
    trades.push({
      externalId: pid, symbol: ins[0].symbol ?? live?.symbol ?? '', direction: dir, orderType: 'market', status: 'open', openedAt: ins[0].time, entry: dec(entry), quantity: dec(qty, 8),
      stop: sides.stop, target: sides.target, unrealised: live && live.unrealizedProfit !== undefined ? dec(live.unrealizedProfit, 4) : null, closures,
    });
  }

  // Positions with no deal in the imported window (opened earlier): record what is open now.
  for (const p of positions) {
    if (trades.some((t) => t.externalId === p.id)) continue;
    const dir: 'buy' | 'sell' = isBuy(p.type) ? 'buy' : 'sell';
    const sides = validSide(dir, p.openPrice, p.stopLoss, p.takeProfit);
    trades.push({ externalId: p.id, symbol: p.symbol, direction: dir, orderType: 'market', status: 'open', openedAt: p.time, entry: dec(p.openPrice), quantity: dec(p.volume, 8), stop: sides.stop, target: sides.target, unrealised: p.unrealizedProfit !== undefined ? dec(p.unrealizedProfit, 4) : null, closures: [] });
  }

  // Pending limit / stop orders. A filled order keeps its id as the position id, so it flips from pending to open on a later sync.
  for (const o of orders) {
    const m = /^ORDER_TYPE_(BUY|SELL)_(LIMIT|STOP)$/.exec(o.type);
    if (!m) { skipped.push({ id: o.id, why: `unsupported order type ${o.type}` }); continue; }
    if (!o.openPrice || trades.some((t) => t.externalId === o.id)) continue;
    const dir = m[1] === 'BUY' ? 'buy' : 'sell';
    const sides = validSide(dir, o.openPrice, o.stopLoss, o.takeProfit);
    trades.push({ externalId: o.id, symbol: o.symbol, direction: dir, orderType: m[2] === 'LIMIT' ? 'limit' : 'stop', status: 'pending', openedAt: o.time, entry: dec(o.openPrice), quantity: dec(o.volume, 8), stop: sides.stop, target: sides.target, unrealised: null, closures: [] });
  }
  return { trades: trades.filter((t) => t.symbol), skipped, orphans };
}

export function guessCategory(symbol: string): string {
  const s = symbol.toUpperCase();
  if (/^(XAU|XAG|XPT|XPD)/.test(s)) return 'metal';
  if (/^(BTC|ETH|LTC|XRP|SOL|DOGE|ADA)/.test(s)) return 'crypto';
  if (/^(US30|US500|USTEC|UK100|DE30|JP225|NAS|SPX|DJ|GER|FRA|HK50|AUS200)/.test(s)) return 'index';
  if (/^(USOIL|UKOIL|XTI|XBR|XNG|WTI|BRENT)/.test(s)) return 'commodity';
  if (/^[A-Z]{6}/.test(s)) return 'forex';
  return 'other';
}
/** Exness appends account-type suffixes (EURUSDm, XAUUSDz, EURUSD_). Journal symbols are kept clean. */
export const cleanSymbol = (s: string) => s.toUpperCase().replace(/[._#]+$/, '').replace(/^([A-Z]{6})[MZCRP]$/, '$1').replace(/^((?:XAU|XAG)USD)[MZCRP]$/, '$1');
