/** Server-side price table (minor units = cents). Mirrors src/config/plans.ts; a test keeps the two in step. */
export type PlanId = 'starter' | 'pro' | 'elite';
export type Interval = 'monthly' | 'yearly';
export const MONTHLY_CENTS: Record<PlanId, number> = { starter: 1000, pro: 3000, elite: 5000 };
export const YEARLY_DISCOUNT_PCT = 5;
export function amountMinor(plan: PlanId, interval: Interval): number | null {
  const m = MONTHLY_CENTS[plan];
  if (!m) return null;
  return interval === 'monthly' ? m : Math.round((m * 12 * (100 - YEARLY_DISCOUNT_PCT)) / 100);
}
/** New period end: extends from the current end if still running, otherwise from now. */
export function nextPeriodEnd(interval: Interval, currentEnd: string | null, now = new Date()): Date {
  const base = currentEnd && new Date(currentEnd) > now ? new Date(currentEnd) : now;
  const d = new Date(base.getTime());
  if (interval === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1); else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}
