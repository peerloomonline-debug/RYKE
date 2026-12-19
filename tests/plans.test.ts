import { describe, expect, it } from 'vitest';
import { FEATURE_PLAN, PLANS, planById, planHas, priceFor } from '../src/config/plans';

describe('plan pricing', () => {
  it('monthly prices are the final prices after 20% off; list price is the undiscounted amount', () => {
    expect(PLANS.map((p) => priceFor(p.monthly, 'monthly').pay)).toEqual(['10.00', '30.00', '50.00']);
    expect(PLANS.map((p) => priceFor(p.monthly, 'monthly').list)).toEqual(['12.50', '37.50', '62.50']);
    for (const p of PLANS) { const x = priceFor(p.monthly, 'monthly'); expect(Number(x.pay)).toBeCloseTo(Number(x.list) * 0.8, 10); }
  });
  it('yearly is 12 months with a further 5% off', () => {
    expect(PLANS.map((p) => priceFor(p.monthly, 'yearly').pay)).toEqual(['114.00', '342.00', '570.00']);
    expect(PLANS.map((p) => priceFor(p.monthly, 'yearly').perMonth)).toEqual(['9.50', '28.50', '47.50']);
    expect(PLANS.map((p) => priceFor(p.monthly, 'yearly').saveVsMonthly)).toEqual(['6.00', '18.00', '30.00']);
  });
  it('higher plans include everything lower plans have', () => {
    const [s, p, e] = PLANS;
    expect(s.features.every((f) => p.features.includes(f))).toBe(true);
    expect(p.features.every((f) => e.features.includes(f))).toBe(true);
    for (const [f, id] of Object.entries(FEATURE_PLAN)) expect(planHas(planById(id as never), f as never)).toBe(true);
    expect(planHas(undefined, 'psychology')).toBe(false);
  });
});
