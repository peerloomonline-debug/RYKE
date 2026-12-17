import { describe, expect, it } from 'vitest';
import { winRateCalc } from '../src/lib/finance/winrate';

const base = { wins: '', losses: '', breakeven: '', avgWin: '', avgLoss: '', target: '' };
describe('win rate calculator', () => {
  it('computes win rate with and without break-even trades', () => {
    const r = winRateCalc({ ...base, wins: '6', losses: '3', breakeven: '1' });
    expect(r.total).toBe(10);
    expect(r.winRate!.toFixed(2)).toBe('60.00');
    expect(r.winRateExBreakeven!.toFixed(2)).toBe('66.67');
    expect(r.lossRate!.toFixed(2)).toBe('30.00');
  });
  it('gives the break-even win rate and expectancy from reward to risk', () => {
    const r = winRateCalc({ ...base, wins: '4', losses: '6', avgWin: '200', avgLoss: '100' });
    expect(r.rr!.toFixed(2)).toBe('2.00');
    expect(r.breakevenWinRate!.toFixed(2)).toBe('33.33');
    expect(r.expectancy!.toFixed(2)).toBe('20.00'); // 0.4*200 - 0.6*100
  });
  it('works out straight wins needed to reach a target, exactly', () => {
    expect(winRateCalc({ ...base, wins: '4', losses: '6', target: '50' }).winsToTarget).toBe(2); // 6/12
    expect(winRateCalc({ ...base, wins: '6', losses: '4', target: '50' }).winsToTarget).toBe(0);
    expect(winRateCalc({ ...base, wins: '1', losses: '2', target: '60' }).winsToTarget).toBe(2); // 3/5
  });
  it('returns nulls, not NaN, when there is nothing to compute, and flags bad input', () => {
    const r = winRateCalc(base);
    expect(r.winRate).toBeNull();
    expect(r.rr).toBeNull();
    const bad = winRateCalc({ ...base, wins: '-1', losses: '2.5', avgWin: '0', target: '100' });
    expect(Object.keys(bad.errors).sort()).toEqual(['avgWin', 'losses', 'target', 'wins']);
  });
});
