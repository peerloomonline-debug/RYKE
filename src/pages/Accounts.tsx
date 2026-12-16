import { FormEvent, useState } from 'react';
import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';
import { Account, BrokerConn } from '../data/types';
import { brokerCall } from '../lib/broker';
import { fmtDateTime } from '../lib/time';
import { D, Dec, fmtMoney, parseDec, sum } from '../lib/finance/money';
import { Gauge, accountRisk } from '../lib/finance/risk';
import { isValidTimeZone } from '../lib/time';
import { orNull, useAction, useForm } from '../lib/form';
import { Alert, Card, Confirm, Empty, Field, Modal, Options, PageHead, Stat } from '../components/ui';

const TYPES = { live: 'Live', demo: 'Demo', prop_challenge: 'Prop firm challenge', prop_funded: 'Prop firm funded' };

function Meter({ label, g, currency }: { label: string; g: Gauge; currency: string }) {
  return (
    <div className={`meter ${g.state}`}>
      <div><span>{label}</span><span>{g.limit ? `${fmtMoney(g.used, currency)} of ${fmtMoney(g.limit, currency)}` : 'No limit set'}</span></div>
      <i role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.usedPct ? Math.min(100, g.usedPct.toNumber()) : 0}><i style={{ width: `${g.usedPct ? Math.min(100, g.usedPct.toNumber()) : 0}%` }} /></i>
      {g.remaining && <small>{g.state === 'breached' ? 'Limit breached' : g.state === 'warning' ? 'Approaching limit' : 'Within limit'} · {fmtMoney(g.remaining, currency)} remaining</small>}
    </div>
  );
}

export default function Accounts() {
  const { data, trades, reload } = useStore();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [snapshot, setSnapshot] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [linking, setLinking] = useState<Account | null>(null);
  const { error, act } = useAction();
  const now = new Date();
  return (
    <>
      <PageHead title="Accounts & risk" sub="Limits are yours to configure. These calculations do not replace your broker's or prop firm's official figures."><button className="primary" onClick={() => setEditing('new')}>Add account</button></PageHead>
      <Alert>{error}</Alert>
      {!data.accounts.length && <Card><Empty title="No trading accounts yet">Add one to begin recording trades.</Empty></Card>}
      <div className="cols">
        {data.accounts.map((acc) => {
          const rule = data.rules.find((r) => r.account_id === acc.id);
          const r = accountRisk(acc, rule, trades, now);
          const used = trades.some((t) => t.accountId === acc.id);
          const latest = data.snapshots.filter((s) => s.account_id === acc.id).sort((a, b) => b.taken_at.localeCompare(a.taken_at))[0];
          const money = (v: D) => fmtMoney(v, acc.currency);
          return (
            <Card key={acc.id} title={acc.name} aside={<small>{TYPES[acc.account_type]}{acc.broker ? ` · ${acc.broker}` : ''}{acc.archived ? ' · archived' : ''}</small>}>
              <div className="calc">
                <Stat label="Current balance" value={money(r.balance)} />
                <Stat label="Starting balance" value={money(new Dec(acc.starting_balance))} />
                <Stat label="Account size" value={acc.account_size ? money(new Dec(acc.account_size)) : '—'} />
                <Stat label="Open risk exposure" value={money(r.openRisk)} hint={r.openWithoutRisk ? `${r.openWithoutRisk} open with no risk recorded` : `${r.openCount} open`} />
              </div>
              <Meter label="Daily drawdown (today's realised loss)" g={r.daily} currency={acc.currency} />
              <Meter label={`Maximum drawdown (${rule?.drawdown_mode === 'trailing' ? 'trailing from peak' : 'from starting balance'})`} g={r.overall} currency={acc.currency} />
              {r.overRisk.length > 0 && <Alert kind="warn">{r.overRisk.length} trade(s) exceeded your {money(new Dec(rule!.risk_per_trade!))} risk-per-trade target.</Alert>}
              {r.overTradeLimit && <Alert kind="warn">{r.tradesToday} trades opened today, above your limit of {rule!.max_trades_per_day}.</Alert>}
              {r.daily.remaining && r.openRisk.gt(r.daily.remaining) && <Alert kind="warn">Open risk exceeds what remains of today's loss allowance.</Alert>}
              {latest && <p className="note">Broker-reported {money(new Dec(latest.balance))} on {latest.taken_at.slice(0, 10)}; difference from calculated: {money(new Dec(latest.balance).minus(sum([r.balance])))}.</p>}
              {acc.notes && <p className="prose">{acc.notes}</p>}
              <BrokerStatus acc={acc} conn={data.brokers.find((b) => b.account_id === acc.id)} onLink={() => setLinking(acc)} />
              <div className="row">
                <button className="ghost" onClick={() => setEditing(acc)}>Edit & risk rules</button>
                <button className="ghost" onClick={() => setSnapshot(acc)}>Record broker balance</button>
                {used
                  ? <button className="link" onClick={() => void act(async () => { await run(supabase.from('trading_accounts').update({ archived: !acc.archived }).eq('id', acc.id)); await reload(); })}>{acc.archived ? 'Restore' : 'Archive'}</button>
                  : <button className="link danger-text" onClick={() => setDeleting(acc)}>Delete</button>}
              </div>
            </Card>
          );
        })}
      </div>
      {editing && <AccountForm account={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {linking && <ConnectBroker account={linking} onClose={() => setLinking(null)} />}
      {snapshot && <SnapshotForm account={snapshot} onClose={() => setSnapshot(null)} />}
      {deleting && <Confirm title="Delete account?" message={`${deleting.name} has no trades. It and its risk rules will be removed.`} action="Delete"
        onConfirm={() => void act(async () => { await run(supabase.from('trading_accounts').delete().eq('id', deleting.id)); await reload(); })} onClose={() => setDeleting(null)} />}
    </>
  );
}

function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { data, reload, tz, trades } = useStore();
  const rule = data.rules.find((r) => r.account_id === account?.id);
  const locked = !!account && trades.some((t) => t.accountId === account.id);
  const n = (s: string | null | undefined) => (s ? new Dec(s).toFixed() : '');
  const { values: v, bind } = useForm<Record<string, string>>({
    name: account?.name ?? '', broker: account?.broker ?? '', account_type: account?.account_type ?? 'live', currency: account?.currency ?? 'USD',
    starting_balance: n(account?.starting_balance), account_size: n(account?.account_size), notes: account?.notes ?? '',
    daily_loss_limit: n(rule?.daily_loss_limit), max_drawdown_limit: n(rule?.max_drawdown_limit), drawdown_mode: rule?.drawdown_mode ?? 'static',
    risk_per_trade: n(rule?.risk_per_trade), warn_at_percent: n(rule?.warn_at_percent) || '80', max_trades_per_day: rule?.max_trades_per_day ? String(rule.max_trades_per_day) : '', day_timezone: rule?.day_timezone ?? tz,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, act } = useAction();
  const [createdId, setCreatedId] = useState(account?.id);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!v.name.trim()) f.name = 'Name the account.';
    if (!/^[A-Za-z]{3}$/.test(v.currency)) f.currency = 'Use a 3-letter code such as USD or GHS.';
    if (!parseDec(v.starting_balance)?.gte(0)) f.starting_balance = 'Enter zero or more.';
    if (v.account_size && !parseDec(v.account_size)?.gte(0)) f.account_size = 'Enter zero or more.';
    for (const k of ['daily_loss_limit', 'max_drawdown_limit', 'risk_per_trade']) if (v[k] && !parseDec(v[k])?.gt(0)) f[k] = 'Enter an amount above zero, or leave blank.';
    if (!(Number(v.warn_at_percent) > 0 && Number(v.warn_at_percent) <= 100)) f.warn_at_percent = 'Between 1 and 100.';
    if (v.max_trades_per_day && !/^[1-9]\d*$/.test(v.max_trades_per_day)) f.max_trades_per_day = 'Whole number.';
    if (!isValidTimeZone(v.day_timezone)) f.day_timezone = 'Unknown time zone, e.g. Africa/Accra.';
    setErrors(f);
    if (Object.keys(f).length) return;
    const ok = await act(async () => {
      const row = { name: v.name.trim(), broker: orNull(v.broker), account_type: v.account_type, currency: v.currency.toUpperCase(), starting_balance: v.starting_balance.trim(), account_size: orNull(v.account_size), notes: orNull(v.notes) };
      let id = createdId;
      if (id) await run(supabase.from('trading_accounts').update(row).eq('id', id));
      else { id = (await run(supabase.from('trading_accounts').insert(row).select('id').single()))!.id as string; setCreatedId(id); }
      await run(supabase.from('risk_rules').upsert({
        account_id: id, daily_loss_limit: orNull(v.daily_loss_limit), max_drawdown_limit: orNull(v.max_drawdown_limit), drawdown_mode: v.drawdown_mode,
        risk_per_trade: orNull(v.risk_per_trade), warn_at_percent: v.warn_at_percent, max_trades_per_day: v.max_trades_per_day ? Number(v.max_trades_per_day) : null, day_timezone: v.day_timezone,
      }));
      await reload();
    });
    if (ok) onClose();
  }
  return (
    <Modal title={account ? 'Edit account' : 'New trading account'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="grid-form">
          <Field label="Account name" error={errors.name}><input {...bind('name')} maxLength={80} /></Field>
          <Field label="Broker / prop firm"><input {...bind('broker')} maxLength={80} /></Field>
          <Field label="Account type"><select {...bind('account_type')}><Options items={TYPES} /></select></Field>
          <Field label="Currency" error={errors.currency} hint={locked ? 'Locked: trades exist.' : undefined}><input {...bind('currency')} maxLength={3} disabled={locked} /></Field>
          <Field label="Starting balance" error={errors.starting_balance}><input inputMode="decimal" {...bind('starting_balance')} /></Field>
          <Field label="Account size" error={errors.account_size}><input inputMode="decimal" {...bind('account_size')} /></Field>
          <Field label="Account notes" wide><textarea rows={2} {...bind('notes')} maxLength={4000} /></Field>
          <h3 className="wide">Risk rules (leave blank for none)</h3>
          <Field label="Daily loss limit (amount)" error={errors.daily_loss_limit}><input inputMode="decimal" {...bind('daily_loss_limit')} /></Field>
          <Field label="Maximum drawdown limit (amount)" error={errors.max_drawdown_limit}><input inputMode="decimal" {...bind('max_drawdown_limit')} /></Field>
          <Field label="Drawdown measured"><select {...bind('drawdown_mode')}><Options items={{ static: 'From starting balance', trailing: 'Trailing from peak balance' }} /></select></Field>
          <Field label="Risk-per-trade target (amount)" error={errors.risk_per_trade}><input inputMode="decimal" {...bind('risk_per_trade')} /></Field>
          <Field label="Warn at % of limit" error={errors.warn_at_percent}><input inputMode="numeric" {...bind('warn_at_percent')} /></Field>
          <Field label="Max trades per day" error={errors.max_trades_per_day}><input inputMode="numeric" {...bind('max_trades_per_day')} /></Field>
          <Field label="Trading day time zone" error={errors.day_timezone}><input {...bind('day_timezone')} /></Field>
        </div>
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy} aria-busy={busy}>Save account</button></div>
      </form>
    </Modal>
  );
}

function SnapshotForm({ account, onClose }: { account: Account; onClose: () => void }) {
  const { reload } = useStore();
  const { values: v, bind } = useForm<Record<string, string>>({ balance: '', note: '' });
  const { busy, error, act } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await act(async () => {
      if (!parseDec(v.balance)) throw new Error('Enter the balance as a number.');
      await run(supabase.from('account_snapshots').insert({ account_id: account.id, balance: v.balance.trim(), note: orNull(v.note) }));
      await reload();
    });
    if (ok) onClose();
  }
  return (
    <Modal title={`Broker balance · ${account.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label={`Balance shown by broker (${account.currency})`}><input inputMode="decimal" {...bind('balance')} /></Field>
        <Field label="Note"><input {...bind('note')} maxLength={500} /></Field>
        <Alert>{error}</Alert>
        <div className="actions"><button className="primary" disabled={busy} aria-busy={busy}>Record</button></div>
      </form>
    </Modal>
  );
}

function BrokerStatus({ acc, conn, onLink }: { acc: Account; conn?: BrokerConn; onLink: () => void }) {
  const { reload, tz } = useStore();
  const { busy, error, act } = useAction();
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  if (!conn) return <div className="broker"><div><b>Live broker feed</b><small>Read your MT5 account automatically with a read-only investor password.</small></div><button className="ghost" onClick={onLink}>Connect broker</button></div>;
  const money = (v: string | null) => (v ? fmtMoney(new Dec(v), acc.currency) : '—');
  return (
    <div className="broker on">
      <div>
        <b><span className={`dot ${conn.status === 'connected' && conn.last_error ? 'error' : conn.status}`} /> MT5 {conn.login_hint ?? ''} · {conn.server}</b>
        <small>{conn.status === 'pending' ? 'Connecting to MetaTrader… this can take a minute or two.' : conn.last_error ? conn.last_error : conn.last_synced_at ? `Synced ${fmtDateTime(conn.last_synced_at, tz)}` : 'Waiting for the first sync…'} · Balance {money(conn.balance)} · Equity {money(conn.equity)}</small>
        {note && <small>{note}</small>}
        <Alert>{error}</Alert>
      </div>
      <div className="row">
        <button className="ghost" disabled={busy} aria-busy={busy} onClick={() => void act(async () => {
          const r = await brokerCall('sync', acc.id);
          if (!r.ok) throw new Error(r.error ?? 'Sync failed.');
          setNote(`${r.imported ?? 0} new record(s) imported${r.failed ? `, ${r.failed} could not be saved` : ''}.`);
          await reload();
        })}>Sync now</button>
        <button className="link danger-text" onClick={() => setConfirm(true)}>Disconnect</button>
      </div>
      {confirm && <Confirm title="Disconnect broker?" message="The live feed stops and the stored connection is removed. Trades already imported stay in your journal." action="Disconnect"
        onConfirm={() => void act(async () => { const r = await brokerCall('disconnect', acc.id); if (!r.ok) throw new Error(r.error ?? 'Could not disconnect.'); await reload(); })} onClose={() => setConfirm(false)} />}
    </div>
  );
}

function ConnectBroker({ account, onClose }: { account: Account; onClose: () => void }) {
  const { reload } = useStore();
  const { values: v, bind, set } = useForm<Record<string, string>>({ login: '', password: '', server: '' });
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, act } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!/^\d{4,12}$/.test(v.login.trim())) f.login = 'Your MT5 login is a number.';
    if (v.password.length < 4) f.password = 'Enter the investor password.';
    if (!v.server.trim()) f.server = 'For example Exness-MT5Real2.';
    if (!agree) f.agree = 'Please confirm to continue.';
    setErrors(f);
    if (Object.keys(f).length) return;
    const ok = await act(async () => {
      const r = await brokerCall('connect', account.id, { login: v.login.trim(), password: v.password, server: v.server.trim() });
      set('password', ''); // never keep the password around once it has been sent
      if (!r.ok) {
        // Setting up can take about a minute, long enough for a phone or office network to drop the request even though
        // the server carried on. Check whether the connection was in fact created before reporting a failure.
        const started = r.network && (await supabase.from('broker_connections').select('id').eq('account_id', account.id)).data?.length;
        if (!started) throw new Error(r.error ?? 'Could not connect.');
      }
      void brokerCall('sync', account.id).then(() => reload());
      await reload();
    });
    if (ok) onClose();
  }
  return (
    <Modal title={`Connect broker · ${account.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate autoComplete="off">
        <p className="note">Use the <b>investor (read-only)</b> password, never your trading password. It can view the account but cannot place, change or close trades. RYKE refuses a password that allows trading.</p>
        <div className="grid-form">
          <Field label="MT5 login" error={errors.login}><input inputMode="numeric" autoComplete="off" {...bind('login')} /></Field>
          <Field label="Investor password" error={errors.password}><input type="password" autoComplete="new-password" {...bind('password')} /></Field>
          <Field label="Server" error={errors.server} hint="Shown on the MT5 login screen." wide><input autoComplete="off" placeholder="Exness-MT5Real2" {...bind('server')} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I understand the password is passed to MetaApi, a third-party service that reads my account for RYKE, and is not stored by RYKE.</label>
        {errors.agree && <small className="err">{errors.agree}</small>}
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Starting…' : 'Connect'}</button></div>
      </form>
    </Modal>
  );
}
