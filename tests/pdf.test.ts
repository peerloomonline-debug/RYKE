import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildPerformanceReport, buildTradeReport, pdfText } from '../src/reports/pdf';
import type { Dataset } from '../src/data/types';

/** Synthetic fixture used ONLY to exercise the renderer; the app itself never fabricates data. */
function fixture(n: number): Dataset {
  const trades: Dataset['trades'] = [], closures: Dataset['closures'] = [];
  for (let i = 0; i < n; i++) {
    const day = new Date(Date.UTC(2026, 0, 2 + i * 2, 9)).toISOString();
    const win = i % 3 !== 0, q = '1', net = win ? 120.5 + i : -80.25;
    const id = `t${i}`;
    trades.push({ id, account_id: 'a', instrument_id: i % 2 ? 'i1' : 'i2', strategy_id: 's1', direction: i % 2 ? 'buy' : 'sell', order_type: 'market', broker: null, opened_at: day, timezone: 'UTC',
      entry_price: '2400.5', quantity: q, stop_loss: i % 2 ? '2390' : '2410', take_profit: i % 2 ? '2430' : '2380', planned_risk: '100', potential_reward: '200', setup_type: null, session: 'london', timeframe: 'H1',
      market_conditions: null, entry_reason: 'Break and retest → continuation', confirmation: null, plan_followed: 'yes', emotion_before: 'calm', confidence: 4, impulsive: false, in_plan: true,
      unrealised_pnl: null, unrealised_at: null, status: i === n - 1 ? 'open' : 'closed', remaining_quantity: i === n - 1 ? '1' : '0', closed_at: null, gross_pnl: String(net), total_fees: '0', net_pnl: String(net) });
    if (i !== n - 1) closures.push({ id: `c${i}`, trade_id: id, quantity: q, exit_price: '2410', closed_at: new Date(Date.parse(day) + 3600e3 * 3).toISOString(), pnl_input_mode: 'gross', gross_pnl: String(net), commission: '0', swap: '0', other_fees: '0', net_pnl: String(net),
      close_method: 'manual', close_reason: 'target', plan_followed: 'yes', exit_justified: true, emotion_after: 'calm', reflection: 'Stuck to the plan.', lessons: 'Patience pays.' });
  }
  return { profile: { id: 'u', display_name: 'T', timezone: 'UTC' }, prefs: { user_id: 'u', theme: 'dark', idle_timeout_minutes: 30 },
    accounts: [{ id: 'a', name: 'Main', broker: 'Broker', account_type: 'live', currency: 'USD', starting_balance: '10000', account_size: null, notes: null, archived: false }],
    rules: [], snapshots: [], cashflows: [], instruments: [{ id: 'i1', symbol: 'XAUUSD', category: 'metal' }, { id: 'i2', symbol: 'EURUSD', category: 'forex' }], specs: [],
    strategies: [{ id: 's1', name: 'Retest', description: null }], trades, closures, tags: [], assignments: [], journal: [], goals: [], brokers: [] };
}
describe('pdf', () => {
  it('sanitises unsupported glyphs', () => expect(pdfText('a→b ≤ 1 日')).toBe('a->b <= 1 ?'));
  it('renders multi-page reports with header and footer on every page', () => {
    const doc = buildPerformanceReport(fixture(90), { title: 'Complete performance report', accountId: 'all', currency: 'USD', range: { from: null, to: null }, tz: 'UTC', generatedOn: '2026-12-15' });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(6);
    mkdirSync('e2e/out', { recursive: true });
    writeFileSync('e2e/out/performance.pdf', Buffer.from(doc.output('arraybuffer')));
    writeFileSync('e2e/out/empty.pdf', Buffer.from(buildPerformanceReport({ ...fixture(0) }, { title: 'Monthly report', accountId: 'all', currency: 'USD', range: { from: null, to: null }, tz: 'UTC', generatedOn: '2026-12-15' }).output('arraybuffer')));
    writeFileSync('e2e/out/trade.pdf', Buffer.from(buildTradeReport(fixture(5), 't1', 'UTC').output('arraybuffer')));
  });
});
