import { D, Dec, ZERO, mean, percent, ratio, sum } from './money';
import { DateRange, Period, dayKey, inRange, periodKey, weekdayIndex } from '../time';
import { Dataset, SESSIONS, TradeStatus } from '../../data/types';

export interface AClosure { at: Date; day: string; net: D; gross: D; fees: D; tradeId: string }
export interface ATrade {
  id: string; accountId: string; symbol: string; category: string; strategy: string; session: string; direction: 'buy' | 'sell';
  status: TradeStatus; openedAt: Date; closedAt: Date | null; closeDay: string | null; openDay: string;
  net: D; gross: D; fees: D; plannedRisk: D | null; plannedRR: D | null; openRisk: D | null; unrealised: D | null;
  planFollowed: string | null; impulsive: boolean | null; inPlan: boolean | null; hasStop: boolean; exitUnjustified: boolean;
  tags: string[]; closures: AClosure[];
}

export function buildTrades(data: Dataset, tz: string): ATrade[] {
  const inst = new Map(data.instruments.map((i) => [i.id, i]));
  const strat = new Map(data.strategies.map((s) => [s.id, s.name]));
  const tagCode = new Map(data.tags.map((t) => [t.id, t.code]));
  const tags = new Map<string, string[]>();
  for (const a of data.assignments) tags.set(a.trade_id, [...(tags.get(a.trade_id) ?? []), tagCode.get(a.tag_id) ?? '']);
  const closures = new Map<string, typeof data.closures>();
  for (const c of data.closures) closures.set(c.trade_id, [...(closures.get(c.trade_id) ?? []), c]);
  return data.trades.map((t) => {
    const cs = (closures.get(t.id) ?? []).map((c) => {
      const at = new Date(c.closed_at);
      const fees = new Dec(c.commission).plus(c.swap).plus(c.other_fees);
      return { at, day: dayKey(at, tz), gross: new Dec(c.gross_pnl), fees, net: new Dec(c.gross_pnl).minus(fees), tradeId: t.id, justified: c.exit_justified };
    }).sort((a, b) => a.at.getTime() - b.at.getTime());
    const qty = new Dec(t.quantity);
    const closedQty = sum((closures.get(t.id) ?? []).map((c) => new Dec(c.quantity)));
    const status: TradeStatus = t.status === 'pending' || t.status === 'cancelled' ? t.status : closedQty.isZero() ? 'open' : closedQty.gte(qty) ? 'closed' : 'partial';
    const closedAt = status === 'closed' ? cs[cs.length - 1].at : null;
    const entry = new Dec(t.entry_price);
    const risk = t.planned_risk === null ? null : new Dec(t.planned_risk);
    const openedAt = new Date(t.opened_at);
    return {
      id: t.id, accountId: t.account_id, symbol: inst.get(t.instrument_id)?.symbol ?? '?', category: inst.get(t.instrument_id)?.category ?? 'other',
      strategy: (t.strategy_id && strat.get(t.strategy_id)) || 'Unassigned', session: t.session ? SESSIONS[t.session] : 'Not recorded',
      direction: t.direction, status, openedAt, openDay: dayKey(openedAt, tz), closedAt, closeDay: closedAt ? dayKey(closedAt, tz) : null,
      net: sum(cs.map((c) => c.net)), gross: sum(cs.map((c) => c.gross)), fees: sum(cs.map((c) => c.fees)),
      plannedRisk: risk,
      plannedRR: t.stop_loss && t.take_profit ? ratio(new Dec(t.take_profit).minus(entry).abs(), entry.minus(t.stop_loss).abs()) : null,
      openRisk: status !== 'open' && status !== 'partial' || !risk ? null : risk.times(qty.minus(closedQty)).div(qty),
      unrealised: (status === 'open' || status === 'partial') && t.unrealised_pnl !== null ? new Dec(t.unrealised_pnl) : null,
      planFollowed: t.plan_followed, impulsive: t.impulsive, inPlan: t.in_plan, hasStop: t.stop_loss !== null,
      exitUnjustified: cs.some((c) => c.justified === false), tags: tags.get(t.id) ?? [], closures: cs,
    };
  });
}

export interface EquityPoint { at: Date; day: string; equity: D; drawdown: D; drawdownPct: D | null }

/** Balance after every closing transaction; drawdown is measured from the running peak. */
export function equityCurve(closures: AClosure[], opening: D): EquityPoint[] {
  let equity = opening, peak = opening;
  return [...closures].sort((a, b) => a.at.getTime() - b.at.getTime()).map((c) => {
    equity = equity.plus(c.net);
    if (equity.gt(peak)) peak = equity;
    const drawdown = peak.minus(equity);
    return { at: c.at, day: c.day, equity, drawdown, drawdownPct: peak.gt(0) ? drawdown.div(peak).times(100) : null };
  });
}

export function maxDrawdown(curve: EquityPoint[]): { amount: D; pct: D | null } {
  let amount = ZERO, pct: D | null = null;
  for (const p of curve) {
    if (p.drawdown.gt(amount)) amount = p.drawdown;
    if (p.drawdownPct && (!pct || p.drawdownPct.gt(pct))) pct = p.drawdownPct;
  }
  return { amount, pct: pct ?? (curve.length ? null : ZERO) };
}

export function streaks(results: D[]) {
  let current = 0, longestWin = 0, longestLoss = 0;
  const runs: number[] = [];
  for (const r of results) {
    const sign = r.gt(0) ? 1 : r.lt(0) ? -1 : 0;
    if (sign !== 0 && Math.sign(current) === sign) current += sign;
    else { if (current) runs.push(current); current = sign; }
    longestWin = Math.max(longestWin, current);
    longestLoss = Math.max(longestLoss, -current);
  }
  if (current) runs.push(current);
  return { current, longestWin, longestLoss, runs };
}

export function summarise(closed: ATrade[]) {
  const wins = closed.filter((t) => t.net.gt(0)), losses = closed.filter((t) => t.net.lt(0));
  const n = closed.length;
  const grossProfit = sum(wins.map((t) => t.net)), grossLoss = sum(losses.map((t) => t.net));
  const avgWin = mean(wins.map((t) => t.net)), avgLoss = mean(losses.map((t) => t.net));
  const expectancy = n ? new Dec(wins.length).div(n).times(avgWin ?? ZERO).minus(new Dec(losses.length).div(n).times((avgLoss ?? ZERO).abs())) : null;
  const ordered = [...closed].sort((a, b) => a.closedAt!.getTime() - b.closedAt!.getTime());
  const realisedR = closed.filter((t) => t.plannedRisk?.gt(0)).map((t) => t.net.div(t.plannedRisk!));
  const rr = closed.filter((t) => t.plannedRR).map((t) => t.plannedRR!);
  return {
    total: n, wins: wins.length, losses: losses.length, breakeven: n - wins.length - losses.length,
    net: sum(closed.map((t) => t.net)), grossProfit, grossLoss,
    winRate: percent(wins.length, n), lossRate: percent(losses.length, n),
    /** Null when there are no losses: the ratio is undefined, not infinite. */
    profitFactor: ratio(grossProfit, grossLoss.abs()),
    avgWin, avgLoss, expectancy,
    avgPlannedRR: mean(rr), avgRealisedR: mean(realisedR), rrSample: rr.length, rSample: realisedR.length,
    avgHoldMs: n ? closed.reduce((a, t) => a + (t.closedAt!.getTime() - t.openedAt.getTime()), 0) / n : null,
    streak: streaks(ordered.map((t) => t.net)),
  };
}
export type Summary = ReturnType<typeof summarise>;

export interface Scope { trades: ATrade[]; opening: D; range: DateRange }

/** Applies the date filter consistently: cash P&L by closing-transaction date, trade statistics by final close date. */
export function analyse({ trades, opening, range }: Scope) {
  const all = trades.flatMap((t) => t.closures);
  const before = range.from ? all.filter((c) => c.day < range.from!) : [];
  const periodOpening = opening.plus(sum(before.map((c) => c.net)));
  const closures = all.filter((c) => inRange(c.day, range));
  const closed = trades.filter((t) => t.status === 'closed' && inRange(t.closeDay!, range));
  const curve = equityCurve(closures, periodOpening);
  const open = trades.filter((t) => t.status === 'open' || t.status === 'partial');
  const pending = trades.filter((t) => t.status === 'pending');
  const marked = open.filter((t) => t.unrealised);
  return {
    closed, open, pending, closures, curve, opening: periodOpening,
    summary: summarise(closed),
    realisedNet: sum(closures.map((c) => c.net)), realisedGross: sum(closures.map((c) => c.gross)), fees: sum(closures.map((c) => c.fees)),
    balance: opening.plus(sum(all.map((c) => c.net))),
    unrealised: marked.length ? sum(marked.map((t) => t.unrealised!)) : null,
    unmarkedOpen: open.length - marked.length,
    drawdown: maxDrawdown(curve),
  };
}
export type Analysis = ReturnType<typeof analyse>;

export function byPeriod(closures: AClosure[], p: Period): { key: string; net: D }[] {
  const m = new Map<string, D>();
  for (const c of closures) { const k = periodKey(c.day, p); m.set(k, (m.get(k) ?? ZERO).plus(c.net)); }
  return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([key, net]) => ({ key, net }));
}

export interface Group { label: string; count: number; net: D; winRate: D | null; avg: D | null }
export function groupBy(trades: ATrade[], key: (t: ATrade) => string, order?: string[]): Group[] {
  const m = new Map<string, ATrade[]>();
  for (const t of trades) { const k = key(t); m.set(k, [...(m.get(k) ?? []), t]); }
  const out = [...m].map(([label, ts]) => ({
    label, count: ts.length, net: sum(ts.map((t) => t.net)), winRate: percent(ts.filter((t) => t.net.gt(0)).length, ts.length), avg: mean(ts.map((t) => t.net)),
  }));
  return order ? out.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)) : out.sort((a, b) => b.net.comparedTo(a.net));
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const weekdayOf = (t: ATrade) => WEEKDAYS[weekdayIndex(t.openDay)];

export const HOLD_BUCKETS = ['< 15m', '15m – 1h', '1h – 4h', '4h – 1d', '1d – 1w', '> 1w'];
export function holdBucket(t: ATrade): string {
  const min = (t.closedAt!.getTime() - t.openedAt.getTime()) / 60000;
  const i = [15, 60, 240, 1440, 10080].findIndex((limit) => min < limit);
  return HOLD_BUCKETS[i === -1 ? 5 : i];
}
export const R_BUCKETS = ['≤ -1R', '-1R – 0', '0 – 1R', '1R – 2R', '2R – 3R', '> 3R', 'No risk set'];
export function rBucket(t: ATrade): string {
  if (!t.plannedRisk?.gt(0)) return 'No risk set';
  const r = t.net.div(t.plannedRisk);
  if (r.lte(-1)) return R_BUCKETS[0];
  if (r.lt(0)) return R_BUCKETS[1];
  if (r.lt(1)) return R_BUCKETS[2];
  if (r.lt(2)) return R_BUCKETS[3];
  return r.lte(3) ? R_BUCKETS[4] : R_BUCKETS[5];
}
export const RISK_BUCKETS = ['< 0.5%', '0.5 – 1%', '1 – 2%', '2 – 3%', '> 3%', 'No risk set'];
/** Planned risk as a share of the account's starting balance. */
export function riskBucket(t: ATrade, startingBalance: D): string {
  if (!t.plannedRisk || !startingBalance.gt(0)) return 'No risk set';
  const p = t.plannedRisk.div(startingBalance).times(100);
  const i = [0.5, 1, 2, 3].findIndex((limit) => (limit === 3 ? p.lte(limit) : p.lt(limit)));
  return RISK_BUCKETS[i === -1 ? 4 : i];
}
