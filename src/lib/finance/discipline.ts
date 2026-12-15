import { D, Dec, mean } from './money';
import { ATrade } from './metrics';

/**
 * Discipline score — a transparent self-review aid, not a psychological assessment.
 * Each closed trade starts at 100 and loses the points below (floor 0). The score is the average across trades.
 * Unanswered questions deduct nothing.
 */
export const DEDUCTIONS = [
  { key: 'planNo', points: 30, label: 'Trading plan not followed', test: (t: ATrade) => t.planFollowed === 'no' },
  { key: 'planPartial', points: 15, label: 'Trading plan only partially followed', test: (t: ATrade) => t.planFollowed === 'partially' },
  { key: 'impulsive', points: 20, label: 'Impulsive entry', test: (t: ATrade) => t.impulsive === true },
  { key: 'notInPlan', points: 10, label: 'Entry was not part of the plan', test: (t: ATrade) => t.inPlan === false },
  { key: 'noStop', points: 15, label: 'No stop loss recorded', test: (t: ATrade) => !t.hasStop },
  { key: 'exit', points: 10, label: 'Exit marked as not justified', test: (t: ATrade) => t.exitUnjustified },
] as const;
export const OVER_RISK_POINTS = 15;
export const TAG_POINTS = 10;

export function tradeScore(t: ATrade, riskLimit: D | null): number {
  let score = 100;
  for (const d of DEDUCTIONS) if (d.test(t)) score -= d.points;
  if (riskLimit && t.plannedRisk?.gt(riskLimit)) score -= OVER_RISK_POINTS;
  score -= t.tags.length * TAG_POINTS;
  return Math.max(0, score);
}
export function disciplineScore(closed: ATrade[], riskLimits: Map<string, D>): D | null {
  return mean(closed.map((t) => new Dec(tradeScore(t, riskLimits.get(t.accountId) ?? null))));
}
