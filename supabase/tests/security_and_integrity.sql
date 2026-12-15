-- Run against a database with the migrations applied. It always ends with an exception, which
-- rolls every change back. Success message: "RYKE_TESTS_PASSED".
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  acc uuid; ins uuid; tr uuid; n int; t record; passed int := 0;
begin
  insert into auth.users (id, email, aud, role) values (a, a||'@test.invalid', 'authenticated', 'authenticated'),
                                                     (b, b||'@test.invalid', 'authenticated', 'authenticated');
  if (select count(*) from public.trade_tags where user_id = a) <> 9 then raise 'default tags missing'; end if;
  passed := passed + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  insert into public.trading_accounts (name, currency, starting_balance) values ('A','USD',10000) returning id into acc;
  insert into public.instruments (symbol, category) values ('XAUUSD','metal') returning id into ins;

  begin
    insert into public.trades (account_id, instrument_id, direction, opened_at, timezone, entry_price, quantity, stop_loss)
    values (acc, ins, 'buy', now() - interval '2 hours', 'UTC', 100, 1, 101);
    raise 'BUY stop above entry was accepted';
  exception when check_violation then passed := passed + 1; end;
  begin
    insert into public.trades (account_id, instrument_id, direction, opened_at, timezone, entry_price, quantity, take_profit)
    values (acc, ins, 'sell', now() - interval '2 hours', 'UTC', 100, 1, 101);
    raise 'SELL target above entry was accepted';
  exception when check_violation then passed := passed + 1; end;

  insert into public.trades (account_id, instrument_id, direction, opened_at, timezone, entry_price, quantity, stop_loss, take_profit, status, net_pnl)
  values (acc, ins, 'buy', now() - interval '2 hours', 'UTC', 100, 1, 99, 103, 'closed', 99999) returning id into tr;
  select * into t from public.trades where id = tr;
  if t.status <> 'open' or t.net_pnl <> 0 or t.remaining_quantity <> 1 then raise 'client-supplied totals were trusted'; end if;
  passed := passed + 1;

  insert into public.trade_closures (trade_id, quantity, exit_price, closed_at, pnl_input_mode, gross_pnl, commission, swap, other_fees, close_method, close_reason)
  values (tr, 0.4, 102, now() - interval '1 hour', 'gross', 80.10, 1.05, -0.25, 0.10, 'partial', 'risk');
  select * into t from public.trades where id = tr;
  if t.status <> 'partial' or t.remaining_quantity <> 0.6 or t.net_pnl <> 79.20 then raise 'partial close wrong: % % %', t.status, t.remaining_quantity, t.net_pnl; end if;
  passed := passed + 1;

  begin
    insert into public.trade_closures (trade_id, quantity, exit_price, closed_at, pnl_input_mode, gross_pnl, close_method, close_reason)
    values (tr, 0.7, 102, now(), 'gross', 1, 'manual', 'other');
    raise 'over-close was accepted';
  exception when check_violation then passed := passed + 1; end;

  insert into public.trade_closures (trade_id, quantity, exit_price, closed_at, pnl_input_mode, gross_pnl, commission, close_method, close_reason)
  values (tr, 0.6, 103, now(), 'gross', 180, 2, 'take_profit', 'target');
  select * into t from public.trades where id = tr;
  if t.status <> 'closed' or t.remaining_quantity <> 0 or t.gross_pnl <> 260.10 or t.total_fees <> 2.90 or t.net_pnl <> 257.20 or t.closed_at is null
    then raise 'full close wrong: % % % %', t.status, t.gross_pnl, t.total_fees, t.net_pnl; end if;
  passed := passed + 1;

  begin update public.trades set quantity = 0.5 where id = tr; raise 'shrinking below closed quantity accepted';
  exception when check_violation then passed := passed + 1; end;

  select count(*) into n from public.audit_logs where trade_id = tr;
  if n < 3 then raise 'audit history missing'; end if;
  begin insert into public.audit_logs (user_id, entity, entity_id, action) values (a,'x',tr,'insert'); raise 'audit log writable';
  exception when insufficient_privilege then passed := passed + 1; end;

  -- A second user must see and change nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role','authenticated','aal','aal1')::text, true);
  select (select count(*) from public.trades) + (select count(*) from public.trading_accounts)
       + (select count(*) from public.trade_closures) + (select count(*) from public.instruments)
       + (select count(*) from public.audit_logs) into n;
  if n <> 0 then raise 'user B can read user A rows (%)', n; end if;
  passed := passed + 1;
  update public.trades set entry_reason = 'x' where id = tr; get diagnostics n = row_count;
  if n <> 0 then raise 'user B updated A trade'; end if;
  delete from public.trades where id = tr; get diagnostics n = row_count;
  if n <> 0 then raise 'user B deleted A trade'; end if;
  passed := passed + 2;
  begin
    insert into public.trades (account_id, instrument_id, direction, opened_at, timezone, entry_price, quantity)
    values (acc, ins, 'buy', now(), 'UTC', 1, 1);
    raise 'B created a trade on A account';
  exception when foreign_key_violation then passed := passed + 1; end;
  begin
    insert into public.trade_closures (trade_id, quantity, exit_price, closed_at, pnl_input_mode, gross_pnl, close_method, close_reason)
    values (tr, 0.1, 1, now(), 'gross', 1, 'manual', 'other');
    raise 'B closed A trade';
  exception when foreign_key_violation then passed := passed + 1; end;
  begin
    insert into public.strategies (user_id, name) values (a, 'spoof');
    raise 'B inserted a row as A';
  exception when insufficient_privilege then passed := passed + 1; end;

  reset role;
  set local role anon;
  begin perform 1 from public.trades; raise 'anon can read';
  exception when insufficient_privilege then passed := passed + 1; end;
  reset role;

  -- MFA: a user with a verified factor gets nothing at aal1.
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values (gen_random_uuid(), a, 'totp', 'verified', now(), now(), 'x');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  if (select count(*) from public.trades) <> 0 then raise 'MFA not enforced'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role','authenticated','aal','aal2')::text, true);
  if (select count(*) from public.trades) <> 1 then raise 'aal2 cannot read own data'; end if;
  passed := passed + 2;

  perform public.delete_my_account();
  reset role;
  if exists (select 1 from public.trades where user_id = a) or exists (select 1 from auth.users where id = a)
     or exists (select 1 from public.audit_logs where user_id = a) then raise 'account deletion left data behind'; end if;
  passed := passed + 1;

  raise exception 'RYKE_TESTS_PASSED: % checks', passed;
end $$;
