import { describe, expect, it } from 'vitest';
import { Dec, ZERO, fmtMoney, parseDec } from '../src/lib/finance/money';
import { closureAmounts, planTrade, validatePosition } from '../src/lib/finance/trade';
import { ATrade, analyse, byPeriod, equityCurve, maxDrawdown, streaks, summarise, rBucket, riskBucket, groupBy } from '../src/lib/finance/metrics';
import { accountRisk, gauge } from '../src/lib/finance/risk';
import { disciplineScore, tradeScore } from '../src/lib/finance/discipline';
import { addDays, dayKey, inRange, presetRange, weekStart, zonedToUtc } from '../src/lib/time';

let n = 0;
export function trade(parts: [net: string, day: string][], o: Partial<ATrade> = {}): ATrade {
  const id = `t${++n}`;
  const closures = parts.map(([net, day]) => ({ at: new Date(`${day}T12:00:00Z`), day, net: new Dec(net), gross: new Dec(net), fees: ZERO, tradeId: id }));
  const last = closures[closures.length - 1];
  const status = o.status ?? (closures.length ? 'closed' : 'open');
  return {
    id, accountId: 'a', symbol: 'XAUUSD', category: 'metal', strategy: 'S', session: 'London', direction: 'buy', status,
    openedAt: new Date('2026-01-01T10:00:00Z'), openDay: '2026-01-01', closedAt: status === 'closed' ? last.at : null, closeDay: status === 'closed' ? last.day : null,
    net: closures.reduce((a, c) => a.plus(c.net), ZERO), gross: ZERO, fees: ZERO, plannedRisk: null, plannedRR: null, openRisk: null, unrealised: null,
    planFollowed: null, impulsive: null, inPlan: null, hasStop: true, exitUnjustified: false, tags: [], closures, ...o,
  };
}
const all = { from: null, to: null };

describe('money', () => {
  it('adds decimals exactly', () => expect(new Dec('0.1').plus('0.2').toString()).toBe('0.3'));
  it('rejects non-numbers', () => { for (const bad of ['', 'abc', 'NaN', 'Infinity', '1,000']) expect(parseDec(bad)).toBeNull(); });
  it('formats currency without losing precision', () => {
    expect(fmtMoney(new Dec('1234567.891'), 'USD', true)).toBe('+USD 1,234,567.89');
    expect(fmtMoney(new Dec('-0.001'), 'USD')).toBe('USD 0.00');
    expect(fmtMoney(new Dec('5000'), 'JPY')).toBe('JPY 5,000');
    expect(fmtMoney(null, 'USD')).toBe('—');
  });
});

describe('position validation', () => {
  it('enforces BUY sides', () => {
    const e = validatePosition({ direction: 'buy', entry: '100', quantity: '1', stop: '101', target: '99' });
    expect(Object.keys(e).sort()).toEqual(['stop', 'target']);
    expect(validatePosition({ direction: 'buy', entry: '100', quantity: '1', stop: '99', target: '101' })).toEqual({});
  });
  it('enforces SELL sides', () => {
    expect(validatePosition({ direction: 'sell', entry: '100', quantity: '1', stop: '101', target: '99' })).toEqual({});
    expect(Object.keys(validatePosition({ direction: 'sell', entry: '100', quantity: '1', stop: '99' }))).toEqual(['stop']);
  });
  it('rejects zero size and price', () => expect(Object.keys(validatePosition({ direction: 'buy', entry: '0', quantity: '-1' }))).toEqual(['entry', 'quantity']));
});

describe('trade planning', () => {
  const gold = { contract_size: '100', quote_currency: 'USD', tick_size: '0.01', tick_value: '1', tick_value_currency: 'USD' };
  it('computes distances, R:R, risk, reward and exposure', () => {
    const p = planTrade({ entry: '2400', stop: '2390', target: '2430', quantity: '0.5', spec: gold, accountCurrency: 'USD' });
    expect([p.stopDistance!.toString(), p.targetDistance!.toString(), p.rewardRisk!.toString(), p.risk!.toString(), p.reward!.toString(), p.exposure!.toString()])
      .toEqual(['10', '30', '3', '500', '1500', '120000']);
  });
  it('will not guess without a specification or across currencies', () => {
    expect(planTrade({ entry: '2400', stop: '2390', quantity: '1', spec: null, accountCurrency: 'USD' }).risk).toBeNull();
    const p = planTrade({ entry: '2400', stop: '2390', quantity: '1', spec: gold, accountCurrency: 'GHS' });
    expect(p.risk).toBeNull();
    expect(p.notes.length).toBe(1);
  });
});

describe('P&L and fees', () => {
  it('subtracts commission, swap and fees from gross', () => expect(closureAmounts({ mode: 'gross', amount: '100', commission: '7', swap: '1.5', other: '0.5' })!.net.toString()).toBe('91'));
  it('never deducts costs twice from a net figure', () => {
    const r = closureAmounts({ mode: 'net', amount: '91', commission: '7', swap: '1.5', other: '0.5' })!;
    expect([r.net.toString(), r.gross.toString()]).toEqual(['91', '100']);
  });
  it('treats negative swap as a credit', () => expect(closureAmounts({ mode: 'gross', amount: '-10', swap: '-2' })!.net.toString()).toBe('-8'));
});

describe('summary statistics', () => {
  const s = summarise([trade([['300', '2026-01-02']]), trade([['-100', '2026-01-03']]), trade([['0', '2026-01-04']]), trade([['100', '2026-01-05']])]);
  it('win, loss and breakeven rates', () => expect([s.winRate!.toString(), s.lossRate!.toString(), s.breakeven]).toEqual(['50', '25', 1]));
  it('profit factor', () => expect(s.profitFactor!.toString()).toBe('4'));
  it('expectancy = 0.5×200 − 0.25×100', () => expect(s.expectancy!.toString()).toBe('75'));
  it('average win and loss', () => expect([s.avgWin!.toString(), s.avgLoss!.toString()]).toEqual(['200', '-100']));
  it('has no NaN or Infinity for empty and one-sided samples', () => {
    const e = summarise([]);
    expect([e.winRate, e.profitFactor, e.expectancy, e.avgWin, e.avgHoldMs]).toEqual([null, null, null, null, null]);
    const w = summarise([trade([['5', '2026-01-02']])]);
    expect([w.profitFactor, w.avgLoss, w.expectancy!.toString()]).toEqual([null, null, '5']);
    const l = summarise([trade([['-5', '2026-01-02']])]);
    expect([l.profitFactor!.toString(), l.avgWin, l.expectancy!.toString()]).toEqual(['0', null, '-5']);
  });
  it('realised R and planned reward-to-risk', () => {
    const r = summarise([trade([['200', '2026-01-02']], { plannedRisk: new Dec(100), plannedRR: new Dec(3) })]);
    expect([r.avgRealisedR!.toString(), r.avgPlannedRR!.toString()]).toEqual(['2', '3']);
  });
  it('streaks', () => {
    const k = streaks([1, 1, -1, -1, -1, 0, 1].map((x) => new Dec(x)));
    expect([k.current, k.longestWin, k.longestLoss, k.runs]).toEqual([1, 2, 3, [2, -3, 1]]);
  });
});

describe('equity, drawdown and partial closures', () => {
  const trades = [trade([['500', '2026-01-02']]), trade([['-300', '2026-01-03']]), trade([['-400', '2026-02-01']]), trade([['100', '2026-02-02']])];
  it('max drawdown is peak-to-trough, money and percent', () => {
    const d = maxDrawdown(equityCurve(trades.flatMap((t) => t.closures), new Dec(10000)));
    expect(d.amount.toString()).toBe('700');
    expect(d.pct!.toFixed(4)).toBe('6.6667');
  });
  it('gives no percentage from a zero balance', () => expect(maxDrawdown(equityCurve(trade([['-5', '2026-01-01']]).closures, ZERO)).pct).toBeNull());
  it('date filters carry earlier P&L into the opening balance', () => {
    const a = analyse({ trades, opening: new Dec(10000), range: { from: '2026-02-01', to: null } });
    expect([a.opening.toString(), a.realisedNet.toString(), a.balance.toString(), a.summary.total, a.drawdown.amount.toString()]).toEqual(['10200', '-300', '9900', 2, '400']);
  });
  it('a partly closed position realises cash but is not a completed win', () => {
    const p = trade([['50', '2026-01-02']], { status: 'partial' });
    const a = analyse({ trades: [p], opening: new Dec(100), range: all });
    expect([a.realisedNet.toString(), a.summary.total, a.summary.winRate, a.open.length]).toEqual(['50', 0, null, 1]);
  });
  it('aggregates every closing transaction of a trade', () => {
    const t = trade([['40', '2026-01-02'], ['-10', '2026-01-03']]);
    expect(t.net.toString()).toBe('30');
    expect(byPeriod(t.closures, 'month')[0].net.toString()).toBe('30');
  });
  it('separates unrealised from realised', () => {
    const a = analyse({ trades: [trade([], { unrealised: new Dec('25.5') }), trade([])], opening: ZERO, range: all });
    expect([a.unrealised!.toString(), a.unmarkedOpen, a.realisedNet.toString()]).toEqual(['25.5', 1, '0']);
  });
  it('groups and buckets', () => {
    expect(groupBy(trades, (t) => t.symbol)[0].count).toBe(4);
    expect(rBucket(trade([['250', '2026-01-01']], { plannedRisk: new Dec(100) }))).toBe('2R – 3R');
    expect(riskBucket(trade([['1', '2026-01-01']], { plannedRisk: new Dec(100) }), new Dec(10000))).toBe('1 – 2%');
  });
});

describe('risk rules', () => {
  const acct = { id: 'a', name: 'P', broker: null, account_type: 'prop_challenge' as const, currency: 'USD', starting_balance: '10000', account_size: null, notes: null, archived: false };
  const rule = { account_id: 'a', daily_loss_limit: '500', max_drawdown_limit: '1000', drawdown_mode: 'trailing' as const, risk_per_trade: '100', warn_at_percent: '80', max_trades_per_day: null, day_timezone: 'UTC' };
  it('tracks daily and trailing drawdown with warnings', () => {
    const r = accountRisk(acct, rule, [trade([['600', '2026-03-01']]), trade([['-450', '2026-03-05']], { plannedRisk: new Dec(150) })], new Date('2026-03-05T20:00:00Z'));
    expect([r.daily.state, r.daily.remaining!.toString(), r.overall.used.toString(), r.overall.state, r.overRisk.length]).toEqual(['warning', '50', '450', 'ok', 1]);
  });
  it('withdrawals lower the balance but are never counted as drawdown', () => {
    const flows = [{ id: 'f1', account_id: 'a', kind: 'withdrawal' as const, occurred_on: '2026-03-06', note: null, amount: '3000' }, { id: 'f2', account_id: 'a', kind: 'deposit' as const, occurred_on: '2026-03-07', note: null, amount: '500' }, { id: 'f3', account_id: 'other', kind: 'withdrawal' as const, occurred_on: '2026-03-07', note: null, amount: '999' }];
    const r = accountRisk(acct, rule, [trade([['600', '2026-03-01']]), trade([['-450', '2026-03-05']], { plannedRisk: new Dec(150) })], new Date('2026-03-05T20:00:00Z'), flows);
    expect([r.balance.toString(), r.trading.toString(), r.cash.toString(), r.overall.used.toString()]).toEqual(['7650', '10150', '-2500', '450']);
  });
  it('flags breaches and unset limits', () => {
    expect(gauge(new Dec(600), '500', '80').state).toBe('breached');
    expect(gauge(new Dec(600), null, '80').state).toBe('unset');
  });
});

describe('discipline score', () => {
  it('applies documented deductions with a floor of zero', () => {
    expect(tradeScore(trade([], { planFollowed: 'no', impulsive: true, tags: ['fomo'] }), null)).toBe(40);
    expect(tradeScore(trade([], { planFollowed: 'no', impulsive: true, inPlan: false, hasStop: false, exitUnjustified: true, tags: ['a', 'b', 'c'] }), null)).toBe(0);
    expect(disciplineScore([], new Map())).toBeNull();
  });
});

describe('time zones and date filtering', () => {
  it('converts wall time to UTC including DST', () => {
    expect(zonedToUtc('2026-07-01', '09:30', 'America/New_York').toISOString()).toBe('2026-07-01T13:30:00.000Z');
    expect(zonedToUtc('2026-01-05', '09:30', 'America/New_York').toISOString()).toBe('2026-01-05T14:30:00.000Z');
    expect(zonedToUtc('2026-01-05', '00:00', 'Africa/Accra').toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });
  it('buckets an instant into the zone day', () => expect(dayKey(new Date('2026-03-01T23:30:00Z'), 'Asia/Tokyo')).toBe('2026-03-02'));
  it('presets and ranges', () => {
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(presetRange('month', '2026-12-14')).toEqual({ from: '2026-12-01', to: '2026-12-14' });
    expect(inRange('2026-12-14', presetRange('today', '2026-12-14'))).toBe(true);
  });
});

describe('reward : risk on a real chart trade (index long, 974.14 target vs 324.40 stop)', () => {
  const trade = { entry: '27480', stop: '27155.60', target: '28454.14', quantity: '1', spec: null, accountCurrency: 'USD' };
  it('is target distance divided by stop distance', () => {
    const p = planTrade(trade);
    expect([p.stopDistance!.toString(), p.targetDistance!.toString(), p.rewardRisk!.toFixed(2)]).toEqual(['324.4', '974.14', '3.00']);
  });
  it('is the same for a short mirrored around the entry', () => {
    const p = planTrade({ ...trade, stop: '27804.40', target: '26505.86' });
    expect(p.rewardRisk!.toFixed(2)).toBe('3.00');
  });
  it('explains comma-formatted prices instead of failing silently', () => {
    expect(validatePosition({ direction: 'buy', entry: '27,480.00', quantity: '1' }).entry).toMatch(/without commas/);
  });
});
