-- Trade totals are computed by the database from the closing transactions, never trusted from the client.
create function private.apply_trade_totals() returns trigger language plpgsql security definer set search_path = '' as $$
declare q numeric; g numeric; f numeric; n numeric; last_close timestamptz; first_close timestamptz;
begin
  select coalesce(sum(quantity),0), coalesce(sum(gross_pnl),0), coalesce(sum(commission+swap+other_fees),0),
         coalesce(sum(net_pnl),0), max(closed_at), min(closed_at)
    into q, g, f, n, last_close, first_close
    from public.trade_closures where trade_id = new.id;
  if new.quantity < q then
    raise exception 'Position size cannot be smaller than the quantity already closed (%)', q using errcode = 'check_violation';
  end if;
  if first_close is not null and new.opened_at > first_close then
    raise exception 'Opening time cannot be after a recorded close' using errcode = 'check_violation';
  end if;
  new.remaining_quantity := new.quantity - q;
  new.gross_pnl := g; new.total_fees := f; new.net_pnl := n;
  new.status := case when q = 0 then 'open' when new.remaining_quantity = 0 then 'closed' else 'partial' end;
  new.closed_at := case when new.status = 'closed' then last_close end;
  if new.status = 'closed' then new.unrealised_pnl := null; new.unrealised_at := null; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trades_totals before insert or update on public.trades
  for each row execute function private.apply_trade_totals();

create function private.check_closure() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.trades%rowtype; already numeric;
begin
  if tg_op = 'UPDATE' and new.trade_id <> old.trade_id then
    raise exception 'A closing transaction cannot be moved to another trade' using errcode = 'check_violation';
  end if;
  -- Row lock serialises concurrent closes of the same position.
  select * into t from public.trades where id = new.trade_id and user_id = new.user_id for update;
  if not found then raise exception 'Trade not found' using errcode = 'foreign_key_violation'; end if;
  select coalesce(sum(quantity),0) into already from public.trade_closures where trade_id = new.trade_id and id <> new.id;
  if already + new.quantity > t.quantity then
    raise exception 'Quantity exceeds the open position (% remaining)', t.quantity - already using errcode = 'check_violation';
  end if;
  if new.closed_at < t.opened_at then
    raise exception 'Close time cannot be before the opening time' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger closures_check before insert or update on public.trade_closures
  for each row execute function private.check_closure();

create function private.refresh_trade() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.trades set updated_at = now() where id = coalesce(new.trade_id, old.trade_id);
  return null;
end $$;
create trigger closures_refresh after insert or update or delete on public.trade_closures
  for each row execute function private.refresh_trade();

create function private.lock_account_currency() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.currency <> old.currency and exists (select 1 from public.trades where account_id = old.id) then
    raise exception 'Account currency cannot change once trades are recorded' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger accounts_currency before update on public.trading_accounts
  for each row execute function private.lock_account_currency();

create trigger profiles_touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger prefs_touch before update on public.user_preferences for each row execute function private.touch_updated_at();
create trigger accounts_touch before update on public.trading_accounts for each row execute function private.touch_updated_at();
create trigger rules_touch before update on public.risk_rules for each row execute function private.touch_updated_at();
create trigger specs_touch before update on public.instrument_specifications for each row execute function private.touch_updated_at();
create trigger journal_touch before update on public.journal_entries for each row execute function private.touch_updated_at();
create trigger goals_touch before update on public.trading_goals for each row execute function private.touch_updated_at();

-- Audit trail (written only by the database).
create function private.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then return null; end if;
  -- Skip while the owning user is being deleted (cascade).
  if not exists (select 1 from auth.users where id = (r->>'user_id')::uuid) then return null; end if;
  insert into public.audit_logs (user_id, entity, entity_id, trade_id, action, old_data, new_data)
  values ((r->>'user_id')::uuid, tg_table_name, (r->>'id')::uuid,
          case when tg_table_name = 'trades' then (r->>'id')::uuid else (r->>'trade_id')::uuid end,
          lower(tg_op), o, n);
  return null;
end $$;
create trigger trades_audit after insert or update or delete on public.trades for each row execute function private.audit();
create trigger closures_audit after insert or update or delete on public.trade_closures for each row execute function private.audit();
create trigger accounts_audit after insert or update or delete on public.trading_accounts for each row execute function private.audit();

-- Profile, preferences and default behaviour tags for every new user.
create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, timezone)
  values (new.id, left(new.raw_user_meta_data->>'display_name', 80), coalesce(left(new.raw_user_meta_data->>'timezone', 64), 'UTC'));
  insert into public.user_preferences (user_id) values (new.id);
  insert into public.trade_tags (user_id, code, label)
  select new.id, c, l from (values
    ('fomo','FOMO entry'), ('revenge','Revenge trade'), ('early_exit','Early exit'), ('late_entry','Late entry'),
    ('oversizing','Oversizing'), ('moved_stop','Moved stop loss'), ('off_plan','Outside the plan'),
    ('overtrading','Overtrading'), ('daily_limit','Ignored daily loss limit')) as v(c, l);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();
