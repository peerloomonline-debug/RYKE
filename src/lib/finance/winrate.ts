import { D, Dec, ZERO, parseDec } from './money';

export interface WinRateInput { wins: string; losses: string; breakeven: string; avgWin: string; avgLoss: string; target: string }
export interface WinRateResult {
  total: number; winRate: D | null; winRateExBreakeven: D | null; lossRate: D | null;
  /** Reward-to-risk ratio from average win and average loss. */
  rr: D | null; breakevenWinRate: D | null; expectancy: D | null;
  /** Straight wins needed from here to reach the target win rate; 0 if already there; null when it cannot be computed. */
  winsToTarget: number | null;
  errors: Partial<Record<keyof WinRateInput, string>>;
}

const count = (v: string): number | null => (/^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null);

/** Decimal-safe. A figure that cannot be computed is null, never NaN or Infinity. */
export function winRateCalc(i: WinRateInput): WinRateResult {
  const errors: WinRateResult['errors'] = {};
  const w = count(i.wins || '0'), l = count(i.losses || '0'), b = count(i.breakeven || '0');
  if (w === null) errors.wins = 'Whole number, zero or more.';
  if (l === null) errors.losses = 'Whole number, zero or more.';
  if (b === null) errors.breakeven = 'Whole number, zero or more.';
  const aw = i.avgWin.trim() ? parseDec(i.avgWin) : null, al = i.avgLoss.trim() ? parseDec(i.avgLoss) : null;
  if (i.avgWin.trim() && !aw?.gt(0)) errors.avgWin = 'Enter an amount above zero.';
  if (i.avgLoss.trim() && !al?.gt(0)) errors.avgLoss = 'Enter an amount above zero (as a positive number).';
  const t = i.target.trim() ? parseDec(i.target) : null;
  if (i.target.trim() && !(t && t.gt(0) && t.lt(100))) errors.target = 'Between 0 and 100 (exclusive).';

  const W = w ?? 0, L = l ?? 0, B = b ?? 0, total = W + L + B, decided = W + L;
  const winRate = total ? new Dec(W).div(total).times(100) : null;
  const winRateExBreakeven = decided ? new Dec(W).div(decided).times(100) : null;
  const lossRate = total ? new Dec(L).div(total).times(100) : null;
  const okWin = aw && aw.gt(0) && !errors.avgWin ? aw : null, okLoss = al && al.gt(0) && !errors.avgLoss ? al : null;
  const rr = okWin && okLoss ? okWin.div(okLoss) : null;
  const breakevenWinRate = rr ? new Dec(1).div(rr.plus(1)).times(100) : null;
  const expectancy = okWin && okLoss && winRate ? winRate.div(100).times(okWin).minus(new Dec(1).minus(winRate.div(100)).times(okLoss)) : null;

  let winsToTarget: number | null = null;
  if (t && !errors.target && total) {
    const need = t.div(100).times(total).minus(W).div(new Dec(1).minus(t.div(100)));
    winsToTarget = need.lte(ZERO) ? 0 : need.ceil().toNumber();
  }
  return { total, winRate, winRateExBreakeven, lossRate, rr, breakevenWinRate, expectancy, winsToTarget, errors };
}
