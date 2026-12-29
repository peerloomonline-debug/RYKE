-- One row per successful payment (idempotency key = Paystack reference). Written only by the payments function.
create table if not exists public.payments (
  reference text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null check (plan in ('starter','pro','elite')),
  billing_interval text not null check (billing_interval in ('monthly','yearly')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  provider text not null default 'paystack',
  created_at timestamptz not null default now()
);
alter table public.payments enable row level security;
create policy "payments_select_own" on public.payments for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
create index if not exists payments_user_idx on public.payments(user_id);
