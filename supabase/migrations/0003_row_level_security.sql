-- Row Level Security on every user-owned table, with explicit per-command policies.
do $$
declare t text;
begin
  foreach t in array array['trading_accounts','risk_rules','account_snapshots','instruments','instrument_specifications',
    'strategies','trades','trade_closures','trade_tags','trade_tag_assignments','journal_entries','trading_goals','user_preferences']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t||'_delete', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_insert on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_delete on public.profiles for delete to authenticated using (id = (select auth.uid()));

-- Audit history is read-only for its owner.
alter table public.audit_logs enable row level security;
create policy audit_select on public.audit_logs for select to authenticated using (user_id = (select auth.uid()));

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

-- A user who has enrolled an authenticator must have completed the second factor (aal2).
create function private.mfa_satisfied() returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.jwt()->>'aal') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified')
$$;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.mfa_satisfied() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','user_preferences','trading_accounts','risk_rules','account_snapshots','instruments',
    'instrument_specifications','strategies','trades','trade_closures','trade_tags','trade_tag_assignments',
    'journal_entries','trading_goals','audit_logs']
  loop
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()))', t||'_mfa', t);
  end loop;
end $$;

-- Self-service account deletion. Deletes only the caller; everything they own cascades.
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.mfa_satisfied() then raise exception 'Not authorised'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
