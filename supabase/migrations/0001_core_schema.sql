-- RYKE Trade Intelligence: core schema.
-- Money and prices are NUMERIC (never floating point). Every user-owned row carries user_id,
-- and composite foreign keys (id, user_id) stop a row from pointing at another user's record.

create schema if not exists private;

create function private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark','light')),
  idle_timeout_minutes int not null default 30 check (idle_timeout_minutes between 5 and 480),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.trading_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  broker text check (char_length(broker) <= 80),
  account_type text not null default 'live' check (account_type in ('live','demo','prop_challenge','prop_funded')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  starting_balance numeric(20,4) not null check (starting_balance >= 0),
  account_size numeric(20,4) check (account_size >= 0),
  notes text check (char_length(notes) <= 4000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.risk_rules (
  account_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  daily_loss_limit numeric(20,4) check (daily_loss_limit > 0),
  max_drawdown_limit numeric(20,4) check (max_drawdown_limit > 0),
  drawdown_mode text not null default 'static' check (drawdown_mode in ('static','trailing')),
  risk_per_trade numeric(20,4) check (risk_per_trade > 0),
  warn_at_percent numeric(5,2) not null default 80 check (warn_at_percent > 0 and warn_at_percent <= 100),
  max_trades_per_day int check (max_trades_per_day > 0),
  day_timezone text not null default 'UTC',
  updated_at timestamptz not null default now(),
  foreign key (account_id, user_id) references public.trading_accounts(id, user_id) on delete cascade
);

create table public.account_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  taken_at timestamptz not null default now(),
  balance numeric(20,4) not null,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  foreign key (account_id, user_id) references public.trading_accounts(id, user_id) on delete cascade
);

create table public.instruments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 30),
  category text not null check (category in ('forex','metal','index','commodity','crypto','stock','futures','other')),
  created_at timestamptz not null default now(),
  unique (user_id, symbol),
  unique (id, user_id)
);

create table public.instrument_specifications (
  instrument_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contract_size numeric(20,8) check (contract_size > 0),
  quote_currency text check (quote_currency ~ '^[A-Z]{3}$'),
  tick_size numeric(24,10) check (tick_size > 0),
  tick_value numeric(20,8) check (tick_value > 0),
  tick_value_currency text check (tick_value_currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz not null default now(),
  foreign key (instrument_id, user_id) references public.instruments(id, user_id) on delete cascade
);

create table public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 2000),
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  instrument_id uuid not null,
  strategy_id uuid,
  direction text not null check (direction in ('buy','sell')),
  broker text check (char_length(broker) <= 80),
  opened_at timestamptz not null,
  timezone text not null check (char_length(timezone) <= 64),
  entry_price numeric(24,10) not null check (entry_price > 0),
  quantity numeric(20,8) not null check (quantity > 0),
  stop_loss numeric(24,10) check (stop_loss > 0),
  take_profit numeric(24,10) check (take_profit > 0),
  planned_risk numeric(20,4) check (planned_risk >= 0),
  potential_reward numeric(20,4) check (potential_reward >= 0),
  setup_type text check (char_length(setup_type) <= 80),
  session text check (session in ('asia','london','new_york','overlap','other')),
  timeframe text check (char_length(timeframe) <= 20),
  market_conditions text check (char_length(market_conditions) <= 500),
  entry_reason text check (char_length(entry_reason) <= 4000),
  confirmation text check (char_length(confirmation) <= 4000),
  plan_followed text check (plan_followed in ('yes','no','partially')),
  emotion_before text check (char_length(emotion_before) <= 40),
  confidence int check (confidence between 1 and 5),
  impulsive boolean,
  in_plan boolean,
  unrealised_pnl numeric(20,4),
  unrealised_at timestamptz,
  -- Derived from trade_closures by trigger; client-supplied values are overwritten.
  status text not null default 'open' check (status in ('open','partial','closed')),
  remaining_quantity numeric(20,8) not null default 0,
  closed_at timestamptz,
  gross_pnl numeric(20,4) not null default 0,
  total_fees numeric(20,4) not null default 0,
  net_pnl numeric(20,4) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id) references public.trading_accounts(id, user_id),
  foreign key (instrument_id, user_id) references public.instruments(id, user_id),
  foreign key (strategy_id, user_id) references public.strategies(id, user_id),
  constraint stop_on_loss_side check (stop_loss is null
    or (direction = 'buy' and stop_loss < entry_price) or (direction = 'sell' and stop_loss > entry_price)),
  constraint target_on_profit_side check (take_profit is null
    or (direction = 'buy' and take_profit > entry_price) or (direction = 'sell' and take_profit < entry_price))
);

create table public.trade_closures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trade_id uuid not null,
  quantity numeric(20,8) not null check (quantity > 0),
  exit_price numeric(24,10) not null check (exit_price > 0),
  closed_at timestamptz not null,
  pnl_input_mode text not null check (pnl_input_mode in ('gross','net')),
  gross_pnl numeric(20,4) not null,
  commission numeric(20,4) not null default 0 check (commission >= 0),
  swap numeric(20,4) not null default 0,          -- positive = charge, negative = credit
  other_fees numeric(20,4) not null default 0 check (other_fees >= 0),
  net_pnl numeric(20,4) generated always as (gross_pnl - commission - swap - other_fees) stored,
  close_method text not null check (close_method in ('take_profit','stop_loss','manual','break_even','partial','other')),
  close_reason text not null check (close_reason in ('target','structure','news','risk','trailing_stop','emotional','early_exit','other')),
  plan_followed text check (plan_followed in ('yes','no','partially')),
  exit_justified boolean,
  emotion_after text check (char_length(emotion_after) <= 40),
  reflection text check (char_length(reflection) <= 4000),
  lessons text check (char_length(lessons) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (trade_id, user_id) references public.trades(id, user_id) on delete cascade
);

create table public.trade_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null check (char_length(code) between 1 and 40),
  label text not null check (char_length(label) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (user_id, code),
  unique (id, user_id)
);

create table public.trade_tag_assignments (
  trade_id uuid not null,
  tag_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (trade_id, tag_id),
  foreign key (trade_id, user_id) references public.trades(id, user_id) on delete cascade,
  foreign key (tag_id, user_id) references public.trade_tags(id, user_id) on delete cascade
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('pre_trade','post_trade','daily','weekly','monthly','lesson','strategy')),
  title text not null check (char_length(title) between 1 and 160),
  body text not null default '' check (char_length(body) <= 20000),
  entry_date date not null default current_date,
  trade_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (trade_id, user_id) references public.trades(id, user_id) on delete set null (trade_id)
);

create table public.trading_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  details text check (char_length(details) <= 4000),
  target_date date,
  status text not null default 'active' check (status in ('active','achieved','dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  entity_id uuid not null,
  trade_id uuid,
  action text not null check (action in ('insert','update','delete')),
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index on public.trading_accounts (user_id);
create index on public.risk_rules (user_id);
create index on public.account_snapshots (account_id, taken_at);
create index on public.account_snapshots (user_id);
create index on public.instrument_specifications (user_id);
create index on public.trades (user_id, opened_at desc);
create index on public.trades (user_id, status);
create index on public.trades (account_id, closed_at);
create index on public.trades (instrument_id);
create index on public.trades (strategy_id);
create index on public.trade_closures (trade_id, closed_at);
create index on public.trade_closures (user_id);
create index on public.trade_tag_assignments (tag_id);
create index on public.trade_tag_assignments (user_id);
create index on public.journal_entries (user_id, entry_date desc);
create index on public.journal_entries (trade_id);
create index on public.trading_goals (user_id);
create index on public.audit_logs (user_id, created_at desc);
create index on public.audit_logs (trade_id);
