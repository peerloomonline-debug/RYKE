-- Broker sync (read-only MT5 import). Mirrors the migration "broker_sync" applied to the project.
alter table public.trades add column external_source text check (external_source in ('mt5')), add column external_id text check (char_length(external_id) <= 64);
alter table public.trades add constraint trades_external_pair check ((external_source is null) = (external_id is null));
create unique index trades_external_uq on public.trades (user_id, external_source, external_id) where external_id is not null;
alter table public.trade_closures add column external_id text check (char_length(external_id) <= 64);
create unique index closures_external_uq on public.trade_closures (user_id, external_id) where external_id is not null;

-- One row per connected journal account. No password column exists: the investor password is never stored here.
create table public.broker_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  provider text not null default 'metaapi' check (provider = 'metaapi'),
  platform text not null default 'mt5' check (platform in ('mt5','mt4')),
  login_hint text check (char_length(login_hint) <= 12),
  server text not null check (char_length(server) <= 60),
  provider_account_id text not null,
  region text not null default 'new-york',
  status text not null default 'pending' check (status in ('pending','connected','error')),
  last_error text,
  last_synced_at timestamptz,
  balance numeric(20,4), equity numeric(20,4),
  imported_trades int not null default 0,
  created_at timestamptz not null default now(),
  unique (account_id), unique (id, user_id),
  foreign key (account_id, user_id) references public.trading_accounts(id, user_id) on delete cascade
);
alter table public.broker_connections enable row level security;
create policy broker_connections_select on public.broker_connections for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.broker_connections from authenticated;
