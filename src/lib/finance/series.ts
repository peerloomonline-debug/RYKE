/** Chart series shared by the screens and the PDF report, so both always show the same numbers. */
import { D, Dec, fmtMoney, mean, sum } from './money';
import { AClosure, ATrade, Analysis, Group, HOLD_BUCKETS, R_BUCKETS, RISK_BUCKETS, WEEKDAYS, byPeriod, groupBy, holdBucket, rBucket, riskBucket, weekdayOf } from './metrics';
import { Period, fmtDay } from '../time';

export interface Datum { label: string; value: number; display: string }
export interface BreakdownDatum extends Datum { note: string }

export const periodSeries = (closures: AClosure[], p: Period, currency: string): Datum[] =>
  byPeriod(closures, p).map(({ key, net }) => ({
    label: p === 'year' ? key : p === 'month' ? fmtDay(key) : fmtDay(key).slice(0, 6), value: net.toNumber(), display: fmtMoney(net, currency, true),
  }));

export const equitySeries = (a: Analysis, currency: string): Datum[] => a.curve.length
  ? [{ label: 'Opening', value: a.opening.toNumber(), display: fmtMoney(a.opening, currency) },
     ...a.curve.map((p) => ({ label: fmtDay(p.day), value: p.equity.toNumber(), display: fmtMoney(p.equity, currency) }))]
  : [];
export const cumulativeSeries = (a: Analysis, currency: string): Datum[] => a.curve.map((p) => {
  const v = p.equity.minus(a.opening);
  return { label: fmtDay(p.day), value: v.toNumber(), display: fmtMoney(v, currency, true) };
});
export const drawdownSeries = (a: Analysis, currency: string): Datum[] => a.curve.map((p) => ({
  label: fmtDay(p.day), value: p.drawdown.neg().toNumber(),
  display: `${fmtMoney(p.drawdown.neg(), currency)}${p.drawdownPct ? ` (${p.drawdownPct.toFixed(2)}%)` : ''}`,
}));

const toBreakdown = (groups: Group[], currency: string): BreakdownDatum[] => groups.map((g) => ({
  label: g.label, value: g.net.toNumber(), display: fmtMoney(g.net, currency, true),
  note: `${g.count} trade${g.count === 1 ? '' : 's'} · ${g.winRate ? g.winRate.toFixed(0) : 0}% wins`,
}));
export const byInstrument = (t: ATrade[], c: string) => toBreakdown(groupBy(t, (x) => x.symbol), c);
export const byStrategy = (t: ATrade[], c: string) => toBreakdown(groupBy(t, (x) => x.strategy), c);
export const bySession = (t: ATrade[], c: string) => toBreakdown(groupBy(t, (x) => x.session), c);
export const byWeekday = (t: ATrade[], c: string) => toBreakdown(groupBy(t, weekdayOf, WEEKDAYS), c);
export const byHolding = (t: ATrade[], c: string) => toBreakdown(groupBy(t, holdBucket, HOLD_BUCKETS), c);

const counts = (labels: string[], keys: string[]): Datum[] => labels.map((label) => {
  const n = keys.filter((k) => k === label).length;
  return { label, value: n, display: `${n} trade${n === 1 ? '' : 's'}` };
});
export const rDistribution = (t: ATrade[]) => counts(R_BUCKETS, t.map(rBucket));
export const riskDistribution = (t: ATrade[], startingByAccount: Map<string, D>) =>
  counts(RISK_BUCKETS, t.map((x) => riskBucket(x, startingByAccount.get(x.accountId) ?? new Dec(0))));
export function riskConsistency(t: ATrade[]) {
  const risks = t.flatMap((x) => (x.plannedRisk ? [x.plannedRisk] : []));
  const avg = mean(risks);
  if (!avg) return { count: 0, average: null, min: null, max: null, meanDeviation: null };
  return { count: risks.length, average: avg, min: Dec.min(...risks), max: Dec.max(...risks), meanDeviation: sum(risks.map((r) => r.minus(avg).abs())).div(risks.length) };
}
