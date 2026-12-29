import { D, Dec, ZERO, percent, sum } from './money';
import { dayKey } from '../time';
import { Account, CashFlow, RiskRule } from '../../data/types';
import { ATrade, equityCurve } from './metrics';

export type RiskState = 'ok' | 'warning' | 'breached' | 'unset';
export interface Gauge { used: D; limit: D | null; remaining: D | null; usedPct: D | null; state: RiskState }

export function gauge(used: D, limit: string | null | undefined, warnAt: string): Gauge {
  if (!limit) return { used, limit: null, remaining: null, usedPct: null, state: 'unset' };
  const l = new Dec(limit);
  const usedPct = percent(used, l)!;
  return { used, limit: l, remaining: Dec.max(l.minus(used), ZERO), usedPct, state: usedPct.gte(100) ? 'breached' : usedPct.gte(warnAt) ? 'warning' : 'ok' };
}

export function accountRisk(account: Account, rule: RiskRule | undefined, allTrades: ATrade[], now: Date, flows: CashFlow[] = []) {
  const trades = allTrades.filter((t) => t.accountId === account.id);
  const tz = rule?.day_timezone || 'UTC';
  const today = dayKey(now, tz);
  const closures = trades.flatMap((t) => t.closures);
  const start = new Dec(account.starting_balance);
  // Balance includes deposits and withdrawals; drawdown and the equity curve measure trading only, so a withdrawal is never a loss.
  const cash = sum(flows.filter((f) => f.account_id === account.id).map((f) => (f.kind === 'deposit' ? new Dec(f.amount) : new Dec(f.amount).neg())));
  const trading = start.plus(sum(closures.map((c) => c.net)));
  const balance = trading.plus(cash);
  const curve = equityCurve(closures, start);
  const peak = curve.reduce((p, x) => Dec.max(p, x.equity), start);
  const todayNet = sum(closures.filter((c) => dayKey(c.at, tz) === today).map((c) => c.net));
  const open = trades.filter((t) => t.status === 'open' || t.status === 'partial');
  const warn = rule?.warn_at_percent ?? '80';
  const perTrade = rule?.risk_per_trade ? new Dec(rule.risk_per_trade) : null;
  const tradesToday = trades.filter((t) => t.status !== 'pending' && t.status !== 'cancelled' && dayKey(t.openedAt, tz) === today).length;
  return {
    balance, trading, cash, peak, todayNet, tradesToday,
    daily: gauge(Dec.max(todayNet.neg(), ZERO), rule?.daily_loss_limit, warn),
    overall: gauge(Dec.max((rule?.drawdown_mode === 'trailing' ? peak : start).minus(trading), ZERO), rule?.max_drawdown_limit, warn),
    openRisk: sum(open.flatMap((t) => (t.openRisk ? [t.openRisk] : []))),
    openWithoutRisk: open.filter((t) => !t.openRisk).length,
    openCount: open.length,
    overRisk: perTrade ? trades.filter((t) => t.plannedRisk?.gt(perTrade)) : [],
    overTradeLimit: !!rule?.max_trades_per_day && tradesToday > rule.max_trades_per_day,
  };
}
