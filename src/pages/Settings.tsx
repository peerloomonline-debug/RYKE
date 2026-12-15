import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { passwordProblem } from '../auth/AuthScreen';
import { useStore } from '../data/store';
import { friendly, run, supabase } from '../data/supabase';
import { AuditRow, CATEGORIES } from '../data/types';
import { fmtPlain, parseDec } from '../lib/finance/money';
import { fmtDateTime, isValidTimeZone } from '../lib/time';
import { orNull, useAction, useForm } from '../lib/form';
import { download } from '../lib/csv';
import { Alert, Card, Empty, Field, Modal, Options, PageHead } from '../components/ui';

export default function Settings() {
  return (
    <>
      <PageHead title="Settings" sub="Profile, security, instruments and your data." />
      <div className="cols">
        <Profile /><Security /><Instruments /><Lists /><Data /><Activity />
      </div>
    </>
  );
}

function Profile() {
  const { data, reload } = useStore();
  const { values: v, bind } = useForm<Record<string, string>>({ name: data.profile.display_name ?? '', timezone: data.profile.timezone, theme: data.prefs.theme, idle: String(data.prefs.idle_timeout_minutes) });
  const { busy, error, act } = useAction();
  const [saved, setSaved] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaved(false);
    const ok = await act(async () => {
      if (!isValidTimeZone(v.timezone)) throw new Error('Unknown time zone. Use a name such as Africa/Accra.');
      const idle = Number(v.idle);
      if (!(Number.isInteger(idle) && idle >= 5 && idle <= 480)) throw new Error('Idle timeout must be 5 to 480 minutes.');
      await run(supabase.from('profiles').update({ display_name: orNull(v.name), timezone: v.timezone }).eq('id', data.profile.id));
      await run(supabase.from('user_preferences').update({ theme: v.theme, idle_timeout_minutes: idle }).eq('user_id', data.profile.id));
      await reload();
    });
    setSaved(ok);
  };
  return (
    <Card title="Profile">
      <form onSubmit={submit}>
        <Field label="Display name"><input {...bind('name')} maxLength={80} /></Field>
        <Field label="Reporting time zone" hint="Used to group results by day."><input {...bind('timezone')} /></Field>
        <Field label="Theme"><select {...bind('theme')}><Options items={{ dark: 'Dark', light: 'Light' }} /></select></Field>
        <Field label="Sign out after inactivity (minutes)"><input inputMode="numeric" {...bind('idle')} /></Field>
        <Alert>{error}</Alert>{saved && <Alert kind="info">Saved.</Alert>}
        <div className="actions"><button className="primary" disabled={busy} aria-busy={busy}>Save</button></div>
      </form>
    </Card>
  );
}

function Security() {
  const { refreshMfa } = useAuth();
  const { busy, error, act } = useAction();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState('');
  const [factor, setFactor] = useState<string | null>(null);
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const load = () => supabase.auth.mfa.listFactors().then(({ data }) => setFactor(data?.totp[0]?.id ?? null));
  useEffect(() => { void load(); }, []);
  const change = (e: FormEvent) => {
    e.preventDefault(); setDone('');
    void act(async () => {
      const p = passwordProblem(password);
      if (p) throw new Error(p);
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      await supabase.auth.signOut({ scope: 'others' });
      setPassword(''); setDone('Password changed. Other sessions were signed out.');
    });
  };
  const start = () => act(async () => {
    const all = await supabase.auth.mfa.listFactors();
    for (const f of all.data?.all.filter((x) => x.status !== 'verified') ?? []) await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    if (error) throw error;
    setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  });
  const verify = () => act(async () => {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrol!.id, code: code.trim() });
    if (error) throw error;
    setEnrol(null); setCode(''); await load(); await refreshMfa(); setDone('Two-step verification is on.');
  });
  const disable = () => act(async () => {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor! });
    if (error) throw error;
    await supabase.auth.refreshSession(); await load(); await refreshMfa(); setDone('Two-step verification is off.');
  });
  return (
    <Card title="Security">
      <form onSubmit={change}>
        <Field label="New password" hint="At least 10 characters with letters and numbers."><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <div className="actions"><button className="ghost" disabled={busy || !password} aria-busy={busy}>Change password</button></div>
      </form>
      <h3>Two-step verification</h3>
      {factor && !enrol && <><p className="note">An authenticator app is required at sign-in.</p><button className="ghost" onClick={() => void disable()} disabled={busy} aria-busy={busy}>Turn off</button></>}
      {!factor && !enrol && <button className="ghost" onClick={() => void start()} disabled={busy} aria-busy={busy}>Set up authenticator app</button>}
      {enrol && (
        <div className="enrol">
          <img src={enrol.qr} alt="QR code for your authenticator app" width={180} height={180} />
          <p className="note">Or enter this key manually: <code>{enrol.secret}</code></p>
          <div className="row"><input aria-label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" /><button className="primary" onClick={() => void verify()} disabled={busy} aria-busy={busy}>Confirm</button></div>
        </div>
      )}
      <Alert>{error}</Alert>{done && <Alert kind="info">{done}</Alert>}
    </Card>
  );
}

function Instruments() {
  const { data } = useStore();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  return (
    <Card title="Instruments & contract specifications" aside={<button className="link" onClick={() => setEditing('new')}>Add</button>}>
      {!data.instruments.length && <Empty title="No instruments yet" />}
      <ul className="rows">{data.instruments.map((i) => {
        const s = data.specs.find((x) => x.instrument_id === i.id);
        return <li key={i.id}><button onClick={() => setEditing(i.id)}><span><b>{i.symbol}</b><small>{i.category}</small></span><small>{s ? `contract ${fmtPlain(s.contract_size)} ${s.quote_currency ?? ''} · tick ${fmtPlain(s.tick_size)} = ${fmtPlain(s.tick_value)} ${s.tick_value_currency ?? ''}` : 'No specification'}</small></button></li>;
      })}</ul>
      {editing && <InstrumentForm id={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function InstrumentForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { data, reload } = useStore();
  const inst = data.instruments.find((i) => i.id === id), s = data.specs.find((x) => x.instrument_id === id);
  const n = (x: string | null | undefined) => (x ? fmtPlain(x) : '');
  const { values: v, bind } = useForm<Record<string, string>>({ symbol: inst?.symbol ?? '', category: inst?.category ?? 'forex', contract_size: n(s?.contract_size), quote_currency: s?.quote_currency ?? '', tick_size: n(s?.tick_size), tick_value: n(s?.tick_value), tick_value_currency: s?.tick_value_currency ?? '' });
  const { busy, error, act } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act(async () => {
      if (!v.symbol.trim()) throw new Error('Enter a symbol.');
      for (const k of ['contract_size', 'tick_size', 'tick_value']) if (v[k] && !parseDec(v[k])?.gt(0)) throw new Error('Specification numbers must be above zero.');
      for (const k of ['quote_currency', 'tick_value_currency']) if (v[k] && !/^[A-Za-z]{3}$/.test(v[k])) throw new Error('Currency codes have 3 letters.');
      const row = { symbol: v.symbol.trim().toUpperCase(), category: v.category };
      let key = id;
      if (key) await run(supabase.from('instruments').update(row).eq('id', key));
      else key = (await run(supabase.from('instruments').insert(row).select('id').single()))!.id as string;
      await run(supabase.from('instrument_specifications').upsert({ instrument_id: key, contract_size: orNull(v.contract_size), quote_currency: orNull(v.quote_currency)?.toUpperCase() ?? null, tick_size: orNull(v.tick_size), tick_value: orNull(v.tick_value), tick_value_currency: orNull(v.tick_value_currency)?.toUpperCase() ?? null }));
      await reload();
    });
    if (ok) onClose();
  };
  return (
    <Modal title={id ? 'Edit instrument' : 'New instrument'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid-form">
          <Field label="Symbol"><input {...bind('symbol')} maxLength={30} /></Field>
          <Field label="Category"><select {...bind('category')}><Options items={CATEGORIES} /></select></Field>
          <Field label="Contract size"><input inputMode="decimal" {...bind('contract_size')} /></Field>
          <Field label="Quote currency"><input {...bind('quote_currency')} maxLength={3} /></Field>
          <Field label="Tick size"><input inputMode="decimal" {...bind('tick_size')} /></Field>
          <Field label="Tick value per lot"><input inputMode="decimal" {...bind('tick_value')} /></Field>
          <Field label="Tick value currency"><input {...bind('tick_value_currency')} maxLength={3} /></Field>
        </div>
        <p className="note">Existing trades keep the risk and reward figures saved with them.</p>
        <Alert>{error}</Alert>
        <div className="actions"><button className="primary" disabled={busy} aria-busy={busy}>Save</button></div>
      </form>
    </Modal>
  );
}

function Lists() {
  const { data, reload } = useStore();
  const { busy, error, act } = useAction();
  const [strategy, setStrategy] = useState('');
  const [tag, setTag] = useState('');
  const add = (e: FormEvent, table: 'strategies' | 'trade_tags', value: string, clear: () => void) => {
    e.preventDefault();
    const name = value.trim();
    if (!name) return;
    void act(async () => {
      await run(table === 'strategies' ? supabase.from(table).insert({ name }) : supabase.from(table).insert({ label: name, code: name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) }));
      clear(); await reload();
    });
  };
  return (
    <Card title="Strategies & behaviour tags">
      <ul className="pills">{data.strategies.map((s) => <li key={s.id}>{s.name}<button aria-label={`Delete strategy ${s.name}`} onClick={() => void act(async () => { await run(supabase.from('strategies').delete().eq('id', s.id)); await reload(); })}>✕</button></li>)}</ul>
      <form className="row" onSubmit={(e) => add(e, 'strategies', strategy, () => setStrategy(''))}><input aria-label="New strategy" placeholder="New strategy" value={strategy} onChange={(e) => setStrategy(e.target.value)} maxLength={80} /><button className="ghost" disabled={busy} aria-busy={busy}>Add</button></form>
      <h3>Behaviour tags</h3>
      <ul className="pills">{data.tags.map((t) => <li key={t.id}>{t.label}</li>)}</ul>
      <form className="row" onSubmit={(e) => add(e, 'trade_tags', tag, () => setTag(''))}><input aria-label="New behaviour tag" placeholder="New tag" value={tag} onChange={(e) => setTag(e.target.value)} maxLength={60} /><button className="ghost" disabled={busy} aria-busy={busy}>Add</button></form>
      <Alert>{error}</Alert>
      <p className="note">A strategy used by a trade cannot be deleted.</p>
    </Card>
  );
}

function Data() {
  const { data } = useStore();
  const { session, logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, act } = useAction();
  const destroy = () => act(async () => {
    if (word !== 'DELETE') throw new Error('Type DELETE to confirm.');
    const { error } = await supabase.auth.signInWithPassword({ email: session!.user.email!, password });
    if (error) throw new Error('Password is incorrect.');
    // signInWithPassword gives an aal1 session, so MFA users must complete the second factor first.
    const factors = await supabase.auth.mfa.listFactors();
    if (factors.data?.totp.length) {
      const c = window.prompt('Enter the 6-digit code from your authenticator');
      const res = await supabase.auth.mfa.challengeAndVerify({ factorId: factors.data.totp[0].id, code: c?.trim() ?? '' });
      if (res.error) throw res.error;
    }
    await run(supabase.rpc('delete_my_account'));
    await logout();
  });
  return (
    <Card title="Your data">
      <p className="note">Export everything as JSON. Keep it somewhere safe: it contains your trading history.</p>
      <button className="ghost" onClick={() => download(`ryke-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json')}>Export all data</button>
      <h3>Delete account</h3>
      <p className="note">Permanently removes your login and every record. This cannot be undone. Export first.</p>
      <button className="ghost danger-text" onClick={() => setConfirming(true)}>Delete my account</button>
      {confirming && (
        <Modal title="Delete account permanently?" onClose={() => setConfirming(false)}>
          <Field label="Type DELETE"><input value={word} onChange={(e) => setWord(e.target.value)} /></Field>
          <Field label="Your password"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Alert>{error}</Alert>
          <div className="actions"><button className="ghost" onClick={() => setConfirming(false)}>Keep my account</button><button className="danger" disabled={busy || word !== 'DELETE' || !password} aria-busy={busy} onClick={() => void destroy()}>Delete everything</button></div>
        </Modal>
      )}
    </Card>
  );
}

function Activity() {
  const { data, tz } = useStore();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    void run(supabase.from('audit_logs').select('id,entity,action,old_data,new_data,created_at').order('id', { ascending: false }).limit(40))
      .then((r) => setRows(r as AuditRow[])).catch((e) => setError(friendly(e)));
  }, [data]);
  return (
    <Card title="Recent activity" aside={<small>includes deletions</small>}>
      <Alert>{error}</Alert>
      {!rows.length && !error && <Empty title="No changes recorded yet" />}
      <ol className="audit scroll">{rows.map((r) => <li key={r.id}><time>{fmtDateTime(r.created_at, tz)}</time><b>{r.action} · {r.entity.replace(/_/g, ' ')}</b></li>)}</ol>
    </Card>
  );
}
