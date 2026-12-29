import { run, supabase } from './supabase';
import { Dataset } from './types';

const money = (...cols: string[]) => cols.map((c) => `${c}::text`).join(',');
const COLUMNS: Record<string, [columns: string, order: string]> = {
  trading_accounts: [`id,name,broker,account_type,currency,notes,archived,${money('starting_balance', 'account_size')}`, 'id'],
  risk_rules: [`account_id,drawdown_mode,max_trades_per_day,day_timezone,${money('daily_loss_limit', 'max_drawdown_limit', 'risk_per_trade', 'warn_at_percent')}`, 'account_id'],
  account_snapshots: [`id,account_id,taken_at,note,${money('balance')}`, 'id'],
  instruments: ['id,symbol,category', 'id'],
  instrument_specifications: [`instrument_id,quote_currency,tick_value_currency,${money('contract_size', 'tick_size', 'tick_value')}`, 'instrument_id'],
  strategies: ['id,name,description', 'id'],
  trades: [`id,account_id,instrument_id,strategy_id,direction,broker,opened_at,timezone,setup_type,session,timeframe,market_conditions,entry_reason,confirmation,plan_followed,emotion_before,confidence,impulsive,in_plan,unrealised_at,order_type,status,closed_at,${money('entry_price', 'quantity', 'stop_loss', 'take_profit', 'planned_risk', 'potential_reward', 'unrealised_pnl', 'remaining_quantity', 'gross_pnl', 'total_fees', 'net_pnl')}`, 'id'],
  trade_closures: [`id,trade_id,closed_at,pnl_input_mode,close_method,close_reason,plan_followed,exit_justified,emotion_after,reflection,lessons,${money('quantity', 'exit_price', 'gross_pnl', 'commission', 'swap', 'other_fees', 'net_pnl')}`, 'id'],
  trade_tags: ['id,code,label', 'id'],
  trade_tag_assignments: ['trade_id,tag_id', 'trade_id'],
  journal_entries: ['id,entry_type,title,body,entry_date,trade_id', 'id'],
  broker_connections: [`id,account_id,login_hint,server,status,last_error,last_synced_at,imported_trades,${money('balance', 'equity')}`, 'id'],
  trading_goals: ['id,title,details,target_date,status', 'id'],
  cash_flows: [`id,account_id,kind,occurred_on,note,${money('amount')}`, 'id'],
};

/** PostgREST caps a response at 1000 rows, so page until a short page arrives. Row Level Security scopes every query. */
async function all<T>(table: string): Promise<T[]> {
  const [columns, order] = COLUMNS[table];
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(columns).order(order);
    if (table === 'trade_tag_assignments') q = q.order('tag_id');
    const page = (await run(q.range(from, from + 999))) as unknown as T[];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export async function loadDataset(userId: string): Promise<Dataset> {
  const [profile, prefs, accounts, rules, snapshots, instruments, specs, strategies, trades, closures, tags, assignments, journal, goals, brokers, cashflows] = await Promise.all([
    run(supabase.from('profiles').select('id,display_name,timezone').eq('id', userId).single()),
    run(supabase.from('user_preferences').select('user_id,theme,idle_timeout_minutes').eq('user_id', userId).single()),
    all('trading_accounts'), all('risk_rules'), all('account_snapshots'), all('instruments'), all('instrument_specifications'), all('strategies'),
    all('trades'), all('trade_closures'), all('trade_tags'), all('trade_tag_assignments'), all('journal_entries'), all('trading_goals'), all('broker_connections'), all('cash_flows'),
  ]);
  return { profile, prefs, accounts, rules, snapshots, instruments, specs, strategies, trades, closures, tags, assignments, journal, goals, brokers, cashflows } as Dataset;
}
