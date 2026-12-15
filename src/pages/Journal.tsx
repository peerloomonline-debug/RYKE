import { FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';
import { ENTRY_TYPES, Goal, JournalEntry } from '../data/types';
import { fmtDay } from '../lib/time';
import { orNull, useAction, useForm } from '../lib/form';
import { Alert, Card, Confirm, Empty, Field, Modal, Options, PageHead } from '../components/ui';

const STATUS = { active: 'Active', achieved: 'Achieved', dropped: 'Dropped' };

export default function Journal() {
  const { data, reload } = useStore();
  const [params, setParams] = useSearchParams();
  const linked = params.get('trade');
  const [entry, setEntry] = useState<JournalEntry | 'new' | null>(linked ? 'new' : null);
  const [goal, setGoal] = useState<Goal | 'new' | null>(null);
  const [del, setDel] = useState<{ table: 'journal_entries' | 'trading_goals'; id: string; name: string } | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const { error, act } = useAction();
  const symbol = (tradeId: string) => data.instruments.find((i) => i.id === data.trades.find((t) => t.id === tradeId)?.instrument_id)?.symbol ?? 'trade';
  const needle = q.trim().toLowerCase();
  const entries = data.journal
    .filter((j) => (!type || j.entry_type === type) && (!needle || `${j.title} ${j.body} ${j.entry_date}`.toLowerCase().includes(needle)))
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date));
  const lessons = data.closures.filter((c) => c.lessons && (!needle || c.lessons.toLowerCase().includes(needle))).sort((a, b) => b.closed_at.localeCompare(a.closed_at));
  const closeEntry = () => { setEntry(null); if (linked) setParams({}, { replace: true }); };
  return (
    <>
      <PageHead title="Journal" sub="Notes, reviews, goals and lessons."><button className="ghost" onClick={() => setGoal('new')}>New goal</button><button className="primary" onClick={() => setEntry('new')}>New entry</button></PageHead>
      <Alert>{error}</Alert>
      <div className="cols wide-left">
        <Card title="Entries">
          <div className="filters">
            <input type="search" aria-label="Search journal" placeholder="Search entries and lessons…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select aria-label="Entry type" value={type} onChange={(e) => setType(e.target.value)}><Options items={ENTRY_TYPES} blank="All types" /></select>
          </div>
          {!entries.length && <Empty title={data.journal.length ? 'No matching entries' : 'Your journal is empty'} />}
          {entries.map((j) => (
            <article className="closure" key={j.id}>
              <header><b>{j.title}</b><small>{ENTRY_TYPES[j.entry_type]} · {fmtDay(j.entry_date)}</small></header>
              <p className="prose">{j.body}</p>
              <div className="row">{j.trade_id && <Link to={`/trades/${j.trade_id}`}>Linked {symbol(j.trade_id)}</Link>}<button className="link" onClick={() => setEntry(j)}>Edit</button><button className="link danger-text" onClick={() => setDel({ table: 'journal_entries', id: j.id, name: j.title })}>Delete</button></div>
            </article>
          ))}
        </Card>
        <div>
          <Card title="Trading goals">
            {!data.goals.length && <Empty title="No goals set" />}
            {data.goals.map((g) => (
              <article className="closure" key={g.id}>
                <header><b>{g.title}</b><span className={`badge ${g.status}`}>{STATUS[g.status]}</span></header>
                {g.target_date && <small>Target {fmtDay(g.target_date)}</small>}
                {g.details && <p className="prose">{g.details}</p>}
                <div className="row"><button className="link" onClick={() => setGoal(g)}>Edit</button><button className="link danger-text" onClick={() => setDel({ table: 'trading_goals', id: g.id, name: g.title })}>Delete</button></div>
              </article>
            ))}
          </Card>
          <Card title="Lessons from closed trades">
            {!lessons.length && <Empty title="Lessons you record when closing appear here" />}
            {lessons.slice(0, 20).map((c) => <article className="closure" key={c.id}><p className="prose">{c.lessons}</p><Link to={`/trades/${c.trade_id}`}>{symbol(c.trade_id)} · {fmtDay(c.closed_at.slice(0, 10))}</Link></article>)}
          </Card>
        </div>
      </div>
      {entry && <EntryForm entry={entry === 'new' ? undefined : entry} tradeId={linked} onClose={closeEntry} />}
      {goal && <GoalForm goal={goal === 'new' ? undefined : goal} onClose={() => setGoal(null)} />}
      {del && <Confirm title="Delete?" message={`“${del.name}” will be permanently deleted.`} action="Delete" onClose={() => setDel(null)}
        onConfirm={() => void act(async () => { await run(supabase.from(del.table).delete().eq('id', del.id)); await reload(); })} />}
    </>
  );
}

function EntryForm({ entry, tradeId, onClose }: { entry?: JournalEntry; tradeId: string | null; onClose: () => void }) {
  const { data, reload, today } = useStore();
  const { values: v, bind } = useForm<Record<string, string>>({
    entry_type: entry?.entry_type ?? (tradeId ? 'post_trade' : 'daily'), title: entry?.title ?? '', body: entry?.body ?? '',
    entry_date: entry?.entry_date ?? today, trade_id: entry?.trade_id ?? tradeId ?? '',
  });
  const { busy, error, act } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await act(async () => {
      if (!v.title.trim()) throw new Error('Give the entry a title.');
      const row = { entry_type: v.entry_type, title: v.title.trim(), body: v.body, entry_date: v.entry_date || today, trade_id: orNull(v.trade_id) };
      await run(entry ? supabase.from('journal_entries').update(row).eq('id', entry.id) : supabase.from('journal_entries').insert(row));
      await reload();
    });
    if (ok) onClose();
  }
  return (
    <Modal title={entry ? 'Edit entry' : 'New entry'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid-form">
          <Field label="Type"><select {...bind('entry_type')}><Options items={ENTRY_TYPES} /></select></Field>
          <Field label="Date"><input type="date" {...bind('entry_date')} /></Field>
          <Field label="Title" wide><input {...bind('title')} maxLength={160} /></Field>
          <Field label="Entry" wide><textarea rows={8} {...bind('body')} maxLength={20000} /></Field>
          <Field label="Linked trade" wide><select {...bind('trade_id')}><option value="">None</option>{[...data.trades].sort((a, b) => b.opened_at.localeCompare(a.opened_at)).map((t) => <option key={t.id} value={t.id}>{data.instruments.find((i) => i.id === t.instrument_id)?.symbol} {t.direction.toUpperCase()} · {fmtDay(t.opened_at.slice(0, 10))}</option>)}</select></Field>
        </div>
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy} aria-busy={busy}>Save entry</button></div>
      </form>
    </Modal>
  );
}

function GoalForm({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { reload } = useStore();
  const { values: v, bind } = useForm<Record<string, string>>({ title: goal?.title ?? '', details: goal?.details ?? '', target_date: goal?.target_date ?? '', status: goal?.status ?? 'active' });
  const { busy, error, act } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await act(async () => {
      if (!v.title.trim()) throw new Error('Describe the goal.');
      const row = { title: v.title.trim(), details: orNull(v.details), target_date: orNull(v.target_date), status: v.status };
      await run(goal ? supabase.from('trading_goals').update(row).eq('id', goal.id) : supabase.from('trading_goals').insert(row));
      await reload();
    });
    if (ok) onClose();
  }
  return (
    <Modal title={goal ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Goal"><input {...bind('title')} maxLength={160} /></Field>
        <Field label="Details"><textarea rows={4} {...bind('details')} maxLength={4000} /></Field>
        <Field label="Target date"><input type="date" {...bind('target_date')} /></Field>
        <Field label="Status"><select {...bind('status')}><Options items={STATUS} /></select></Field>
        <Alert>{error}</Alert>
        <div className="actions"><button className="primary" disabled={busy} aria-busy={busy}>Save goal</button></div>
      </form>
    </Modal>
  );
}
