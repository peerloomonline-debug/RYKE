-- Deposits and withdrawals. They change the account balance but are never counted as trading profit or loss.
create table public.cash_flows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  kind text not null check (kind in ('deposit','withdrawal')),
  amount numeric(20,4) not null check (amount > 0),
  occurred_on date not null default current_date,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  foreign key (account_id, user_id) references public.trading_accounts(id, user_id) on delete cascade
);
create index on public.cash_flows (account_id, occurred_on);
create index on public.cash_flows (user_id);
alter table public.cash_flows enable row level security;
create policy cash_flows_select on public.cash_flows for select to authenticated using (user_id = (select auth.uid()));
create policy cash_flows_insert on public.cash_flows for insert to authenticated with check (user_id = (select auth.uid()));
create policy cash_flows_update on public.cash_flows for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy cash_flows_delete on public.cash_flows for delete to authenticated using (user_id = (select auth.uid()));
create policy cash_flows_mfa on public.cash_flows as restrictive for all to authenticated using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));
revoke all on public.cash_flows from anon;
