import { describe, expect, it } from 'vitest';
import { cleanSymbol, dec, guessCategory, mapTerminal } from '../supabase/functions/broker/mt5';

const deal = (o: Record<string, unknown>) => ({ id: 'd', type: 'DEAL_TYPE_BUY', positionId: 'p1', symbol: 'XAUUSDm', volume: 0.1, price: 2400, profit: 0, commission: 0, swap: 0, time: '2026-12-01T09:00:00Z', ...o }) as never;

describe('MetaTrader mapping', () => {
  it('maps a fully closed long with charges as positive costs', () => {
    const m = mapTerminal([
      deal({ id: '1', entryType: 'DEAL_ENTRY_IN', commission: -0.35 }),
      deal({ id: '2', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', price: 2410.5, profit: 105, commission: -0.35, swap: -0.2, time: '2026-12-01T10:00:00Z', reason: 'DEAL_REASON_TP' }),
    ], [], []);
    expect(m.trades).toHaveLength(1);
    const t = m.trades[0];
    expect(t).toMatchObject({ direction: 'buy', entry: '2400', quantity: '0.1', status: 'open' });
    expect(t.closures[0]).toMatchObject({ externalId: '2', gross: '105', commission: '0.7', swap: '0.2', method: 'take_profit' });
  });
  it('handles partial closes and caps closed volume at the opened volume', () => {
    const m = mapTerminal([
      deal({ id: '1', entryType: 'DEAL_ENTRY_IN', volume: 1 }),
      deal({ id: '2', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', volume: 0.4, price: 2405, profit: 200 }),
      deal({ id: '3', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', volume: 0.9, price: 2410, profit: 300 }),
    ], [], []);
    expect(m.trades[0].closures.map((c) => c.quantity)).toEqual(['0.4', '0.6']);
  });
  it('turns a commission rebate into a swap credit, never a negative charge', () => {
    const m = mapTerminal([deal({ id: '1', entryType: 'DEAL_ENTRY_IN' }), deal({ id: '2', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', price: 2401, commission: 0.5 })], [], []);
    expect(m.trades[0].closures[0]).toMatchObject({ commission: '0', swap: '-0.5' });
  });
  it('ignores balance deals and returns closures for positions opened before the window', () => {
    const m = mapTerminal([deal({ id: 'b', type: 'DEAL_TYPE_BALANCE', positionId: undefined }), deal({ id: '9', positionId: 'old', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', price: 2400 })], [], []);
    expect(m.trades).toHaveLength(0);
    expect(m.orphans).toHaveLength(1);
    expect(m.orphans[0]).toMatchObject({ positionId: 'old' });
    expect(m.orphans[0].closures[0]).toMatchObject({ externalId: '9', exitPrice: '2400' });
  });
  it('records open positions and pending limit/stop orders; drops stops on the wrong side', () => {
    const m = mapTerminal([], [{ id: 'p5', type: 'POSITION_TYPE_SELL', symbol: 'EURUSD', time: '2026-12-02T08:00:00Z', openPrice: 1.1, volume: 0.5, stopLoss: 1.09, takeProfit: 1.08, unrealizedProfit: 12.5 }],
      [{ id: 'o1', type: 'ORDER_TYPE_BUY_LIMIT', symbol: 'XAUUSD', time: '2026-12-02T09:00:00Z', openPrice: 2380, volume: 0.1, stopLoss: 2390, takeProfit: 2430 }, { id: 'o2', type: 'ORDER_TYPE_BUY_STOP_LIMIT', symbol: 'XAUUSD', time: '2026-12-02T09:00:00Z', openPrice: 2380, volume: 0.1 }]);
    const [pos, ord] = m.trades;
    expect(pos).toMatchObject({ direction: 'sell', stop: null, target: '1.08', unrealised: '12.5' });
    expect(ord).toMatchObject({ orderType: 'limit', status: 'pending', direction: 'buy', stop: null, target: '2430' });
    expect(m.skipped).toHaveLength(1);
  });
  it('formats decimals without exponents and cleans broker symbol suffixes', () => {
    expect(dec(0.0000001)).toBe('0.0000001');
    expect(dec(1.5e-9, 8)).toBe('0');
    expect(cleanSymbol('XAUUSDm')).toBe('XAUUSD');
    expect(cleanSymbol('EURUSDz')).toBe('EURUSD');
    expect(cleanSymbol('BTCUSD')).toBe('BTCUSD');
    expect(guessCategory('XAUUSD')).toBe('metal');
    expect(guessCategory('EURUSD')).toBe('forex');
  });
});
