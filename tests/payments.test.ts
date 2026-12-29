import { describe, expect, it } from 'vitest';
import { PLANS, priceFor } from '../src/config/plans';
import { amountMinor, nextPeriodEnd } from '../supabase/functions/payments/pricing';

describe('server price table', () => {
  it('matches the pricing page for every plan and interval (in cents)', () => {
    for (const p of PLANS) for (const i of ['monthly', 'yearly'] as const) expect(amountMinor(p.id, i)).toBe(Math.round(Number(priceFor(p.monthly, i).pay) * 100));
  });
  it('rejects unknown plans', () => { expect(amountMinor('gold' as never, 'monthly')).toBeNull(); });
});
describe('subscription period', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  it('starts from now when there is no running period', () => {
    expect(nextPeriodEnd('monthly', null, now).toISOString()).toBe('2027-01-29T10:00:00.000Z');
    expect(nextPeriodEnd('yearly', '2026-01-01T00:00:00Z', now).toISOString()).toBe('2027-12-29T10:00:00.000Z');
  });
  it('extends from the current end when renewing early', () => {
    expect(nextPeriodEnd('monthly', '2027-01-10T00:00:00Z', now).toISOString()).toBe('2027-02-10T00:00:00.000Z');
  });
});
