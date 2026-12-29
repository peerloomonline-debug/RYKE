-- Checkouts started but not yet confirmed. Lets the app confirm a payment without needing a webhook.
create table if not exists public.pending_checkouts (
  reference text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null check (plan in ('starter','pro','elite')),
  billing_interval text not null check (billing_interval in ('monthly','yearly')),
  created_at timestamptz not null default now()
);
alter table public.pending_checkouts enable row level security;
create policy "pending_checkouts_select_own" on public.pending_checkouts for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.pending_checkouts from anon, authenticated;
grant select on public.pending_checkouts to authenticated;
create index if not exists pending_checkouts_user_idx on public.pending_checkouts(user_id);
