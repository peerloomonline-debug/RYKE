import { Dec } from '../lib/finance/money';

/**
 * Plans and pricing: the single source of truth for the pricing page, locks and tests.
 * Monthly prices below are the FINAL prices customers pay (after the 20% launch discount).
 * Yearly = 12 months with a further 5% off. Changing a number here changes every screen.
 */
export type PlanId = 'starter' | 'pro' | 'elite';
export type Interval = 'monthly' | 'yearly';
export type Feature = 'psychology' | 'reports' | 'import' | 'csv';

/** Locks are live. Keep this in step with `billing_config.enforced` in the database (which enforces the account limit server-side). */
export const BILLING_ENFORCED = true;
export const DISCOUNT_PCT = 20;
export const YEARLY_DISCOUNT_PCT = 5;
export const CURRENCY = 'USD';

export interface Plan { id: PlanId; name: string; tagline: string; monthly: number; accounts: number | null; features: Feature[]; bullets: string[]; popular?: boolean }
export const PLANS: Plan[] = [
  { id: 'starter', name: 'Starter', tagline: 'Journal every trade and know your numbers.', monthly: 10, accounts: 1, features: [],
    bullets: ['1 trading account', 'Open, close and pending (limit / stop) orders', 'Dashboard, analytics and trade ledger', 'Win rate calculator', 'Daily journal'] },
  { id: 'pro', name: 'Pro', tagline: 'Add discipline tracking and your broker history.', monthly: 30, accounts: 3, features: ['psychology', 'import', 'reports'], popular: true,
    bullets: ['Everything in Starter', 'Up to 3 trading accounts', 'Psychology and discipline score', 'MT5 history import', 'PDF reports'] },
  { id: 'elite', name: 'Elite', tagline: 'For serious and prop-firm traders.', monthly: 50, accounts: null, features: ['psychology', 'import', 'reports', 'csv'],
    bullets: ['Everything in Pro', 'Unlimited trading accounts', 'CSV export of your trades', 'Early access to new features'] },
];
export const planById = (id: PlanId | null | undefined): Plan | undefined => PLANS.find((p) => p.id === id);
export const planHas = (plan: Plan | undefined, f: Feature): boolean => Boolean(plan?.features.includes(f));
export const FEATURE_PLAN: Record<Feature, PlanId> = { psychology: 'pro', import: 'pro', reports: 'pro', csv: 'elite' };
export const FEATURE_LABEL: Record<Feature, string> = { psychology: 'Psychology and discipline', import: 'MT5 history import', reports: 'PDF reports', csv: 'CSV export' };

export interface Price {
  /** What the customer pays per billing period. */
  pay: string;
  /** Crossed-out price before the discount, for the same period. */
  list: string;
  /** Per-month equivalent of `pay`. */
  perMonth: string;
  /** Yearly only: saving versus paying monthly for 12 months. */
  saveVsMonthly: string | null;
}
const money = (d: InstanceType<typeof Dec>) => d.toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2);
export function priceFor(monthly: number, interval: Interval): Price {
  const m = new Dec(monthly);
  const listM = m.div(new Dec(100 - DISCOUNT_PCT).div(100));
  if (interval === 'monthly') return { pay: money(m), list: money(listM), perMonth: money(m), saveVsMonthly: null };
  const yearly = m.times(12).times(new Dec(100 - YEARLY_DISCOUNT_PCT).div(100));
  return { pay: money(yearly), list: money(listM.times(12)), perMonth: money(yearly.div(12)), saveVsMonthly: money(m.times(12).minus(yearly)) };
}
