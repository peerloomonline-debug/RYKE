-- Subscriptions: one row per user. Written ONLY by the server (service role / payment webhook).
-- Users can read their own row; they can never insert, update or delete it.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('starter','pro','elite')),
  billing_interval text not null check (billing_interval in ('monthly','yearly')),
  status text not null check (status in ('active','trialing','past_due','canceled')),
  current_period_end timestamptz,
  provider text,
  provider_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
create policy "subscriptions_select_own" on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

-- Single-row switch. While `enforced` is false nobody is locked out (no checkout exists yet).
create table if not exists public.billing_config (
  id boolean primary key default true check (id),
  enforced boolean not null default false
);
insert into public.billing_config(id, enforced) values (true, false) on conflict do nothing;
alter table public.billing_config enable row level security;
revoke all on public.billing_config from anon, authenticated;

-- Server-side account limit per plan (client checks are only for display).
create or replace function public.enforce_account_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare on_ boolean; p text; lim int; cnt int;
begin
  select enforced into on_ from public.billing_config where id;
  if not coalesce(on_, false) then return new; end if;
  select plan into p from public.subscriptions
   where user_id = new.user_id and status in ('active','trialing') and (current_period_end is null or current_period_end > now());
  lim := case p when 'starter' then 1 when 'pro' then 3 when 'elite' then 1000 else 0 end;
  select count(*) into cnt from public.trading_accounts where user_id = new.user_id;
  if cnt >= lim then raise exception 'Your plan does not allow more accounts' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function public.enforce_account_limit() from public, anon, authenticated;
drop trigger if exists trading_accounts_plan_limit on public.trading_accounts;
create trigger trading_accounts_plan_limit before insert on public.trading_accounts for each row execute function public.enforce_account_limit();
