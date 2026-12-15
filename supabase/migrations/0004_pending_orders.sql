-- Pending limit/stop orders. A pending order is outside all statistics until it is filled (status -> open).
alter table public.trades add column order_type text not null default 'market' check (order_type in ('market','limit','stop'));
alter table public.trades drop constraint trades_status_check;
alter table public.trades add constraint trades_status_check check (status in ('pending','open','partial','closed','cancelled'));
alter table public.trades add constraint pending_needs_order check (status not in ('pending','cancelled') or order_type <> 'market');
-- apply_trade_totals(): pending -> open/cancelled is the only client-controlled transition; closures cannot be added to pending or cancelled orders.
-- (Function bodies as applied to the project; see the migration history for the full text.)
