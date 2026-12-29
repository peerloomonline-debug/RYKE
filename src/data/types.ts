/** Database rows. NUMERIC columns are selected as text so no precision is lost in transit. */
export type Direction = 'buy' | 'sell';
export type TradeStatus = 'pending' | 'open' | 'partial' | 'closed' | 'cancelled';
export type YesNoPartial = 'yes' | 'no' | 'partially';
export interface Account {
  id: string; name: string; broker: string | null; account_type: 'live' | 'demo' | 'prop_challenge' | 'prop_funded';
  currency: string; starting_balance: string; account_size: string | null; notes: string | null; archived: boolean;
}
export interface RiskRule {
  account_id: string; daily_loss_limit: string | null; max_drawdown_limit: string | null; drawdown_mode: 'static' | 'trailing';
  risk_per_trade: string | null; warn_at_percent: string; max_trades_per_day: number | null; day_timezone: string;
}
export interface Snapshot { id: string; account_id: string; taken_at: string; balance: string; note: string | null }
export interface CashFlow { id: string; account_id: string; kind: 'deposit' | 'withdrawal'; occurred_on: string; note: string | null; amount: string }
export interface Instrument { id: string; symbol: string; category: string }
export interface Spec {
  instrument_id: string; contract_size: string | null; quote_currency: string | null;
  tick_size: string | null; tick_value: string | null; tick_value_currency: string | null;
}
export interface Strategy { id: string; name: string; description: string | null }
export interface Closure {
  id: string; trade_id: string; quantity: string; exit_price: string; closed_at: string; pnl_input_mode: 'gross' | 'net';
  gross_pnl: string; commission: string; swap: string; other_fees: string; net_pnl: string;
  close_method: string; close_reason: string; plan_followed: YesNoPartial | null; exit_justified: boolean | null;
  emotion_after: string | null; reflection: string | null; lessons: string | null;
}
export interface Trade {
  id: string; account_id: string; instrument_id: string; strategy_id: string | null; direction: Direction; broker: string | null;
  opened_at: string; timezone: string; entry_price: string; quantity: string; stop_loss: string | null; take_profit: string | null;
  planned_risk: string | null; potential_reward: string | null; setup_type: string | null; session: string | null; timeframe: string | null;
  market_conditions: string | null; entry_reason: string | null; confirmation: string | null; plan_followed: YesNoPartial | null;
  emotion_before: string | null; confidence: number | null; impulsive: boolean | null; in_plan: boolean | null;
  unrealised_pnl: string | null; unrealised_at: string | null;
  order_type: 'market' | 'limit' | 'stop'; status: TradeStatus; remaining_quantity: string; closed_at: string | null;
  gross_pnl: string; total_fees: string; net_pnl: string;
}
export interface Tag { id: string; code: string; label: string }
export interface TagAssignment { trade_id: string; tag_id: string }
export interface JournalEntry { id: string; entry_type: string; title: string; body: string; entry_date: string; trade_id: string | null }
export interface Goal { id: string; title: string; details: string | null; target_date: string | null; status: 'active' | 'achieved' | 'dropped' }
export interface AuditRow { id: number; entity: string; action: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; created_at: string }
export interface Profile { id: string; display_name: string | null; timezone: string }
export interface Prefs { user_id: string; theme: 'dark' | 'light'; idle_timeout_minutes: number }

export interface BrokerConn { id: string; account_id: string; login_hint: string | null; server: string; status: 'pending' | 'connected' | 'error'; last_error: string | null; last_synced_at: string | null; balance: string | null; equity: string | null; imported_trades: number }

export interface Dataset {
  profile: Profile; prefs: Prefs; accounts: Account[]; rules: RiskRule[]; snapshots: Snapshot[]; instruments: Instrument[];
  specs: Spec[]; strategies: Strategy[]; trades: Trade[]; closures: Closure[]; tags: Tag[]; assignments: TagAssignment[];
  journal: JournalEntry[]; goals: Goal[]; brokers: BrokerConn[]; cashflows: CashFlow[];
}

export const EMOTIONS = ['calm', 'focused', 'confident', 'neutral', 'hesitant', 'anxious', 'fearful', 'excited', 'greedy', 'frustrated', 'relieved', 'regretful'];
export const SESSIONS: Record<string, string> = { asia: 'Asia', london: 'London', new_york: 'New York', overlap: 'London / NY overlap', other: 'Other' };
export const CATEGORIES = ['forex', 'metal', 'index', 'commodity', 'crypto', 'stock', 'futures', 'other'];
export const CLOSE_METHODS: Record<string, string> = { take_profit: 'Take profit reached', stop_loss: 'Stop loss triggered', manual: 'Manual close', break_even: 'Break-even', partial: 'Partial close', other: 'Other' };
export const CLOSE_REASONS: Record<string, string> = { target: 'Target reached', structure: 'Market structure changed', news: 'News or volatility', risk: 'Risk management', trailing_stop: 'Trailing stop', emotional: 'Emotional decision', early_exit: 'Early exit', other: 'Other' };
export const ENTRY_TYPES: Record<string, string> = { pre_trade: 'Pre-trade note', post_trade: 'Post-trade reflection', daily: 'Daily review', weekly: 'Weekly review', monthly: 'Monthly review', lesson: 'Lesson learned', strategy: 'Strategy observation' };
