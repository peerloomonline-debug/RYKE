import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../data/store';
import { friendly, run, supabase } from '../data/supabase';
import { AuditRow, CLOSE_METHODS, CLOSE_REASONS, ENTRY_TYPES, SESSIONS } from '../data/types';
import { Dec, fmtMoney, fmtNum, fmtPlain, parseDec } from '../lib/finance/money';
import { fmtDateTime, fmtDay, fmtDuration, zonedParts, zonedToUtc } from '../lib/time';
import { useAction } from '../lib/form';
import { Alert, Card, Confirm, Empty, Field, PageHead, Stat, tone } from '../components/ui';
import { TagPicker, saveTags } from '../components/TagPicker';

export default function TradeDetail() {
  const { id } = useParams();
  const { data, trades, reload, tz } = useStore();
  const navigate = useNavigate();
  const { busy, error, act } = useAction();
  const [confirm, setConfirm] = useState<{ kind: 'trade' } | { kind: 'closure'; id: string } | null>(null);
  const [mark, setMark] = useState('');
  const [fill, setFill] = useState<{ price: string; date: string; time: string } | null>(null);
  const [history, setHistory] = useState<AuditRow[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const t = data.trades.find((x) => x.id === id);
  const a = trades.find((x) => x.id === id);

  useEffect(() => {
    void run(supabase.from('audit_logs').select('id,entity,action,old_data,new_data,created_at').eq('trade_id', id!).order('id', { ascending: false }).limit(100))
      .then((rows) => setHistory(rows as AuditRow[])).catch((e) => setHistoryError(friendly(e)));
  }, [id, data]);

  if (!t || !a) return <Empty title="Trade not found"><Link to="/trades">Back to the ledger</Link></Empty>;
  const account = data.accounts.find((x) => x.id === t.account_id)!;
  const money = (v: string | null, signed = false) => fmtMoney(v === null ? null : new Dec(v), account.currency, signed);
  const closures = data.closures.filter((c) => c.trade_id === t.id).sort((x, y) => x.closed_at.localeCompare(y.closed_at));
  const tagIds = data.assignments.filter((x) => x.trade_id === t.id).map((x) => x.tag_id);
  const notes = data.journal.filter((j) => j.trade_id === t.id);
  const rows: [string, string | null | undefined][] = [
    ['Account', account.name], ['Broker / prop firm', t.broker ?? account.broker], [t.status === 'pending' || t.status === 'cancelled' ? 'Order placed' : 'Opened', `${fmtDateTime(t.opened_at, t.timezone)} (${t.timezone})`],
    [t.order_type === 'market' ? 'Entry price' : `Entry price (${t.order_type} order)`, fmtPlain(t.entry_price)], ['Stop loss', fmtPlain(t.stop_loss)], ['Take profit', fmtPlain(t.take_profit)],
    ['Lot size', fmtPlain(t.quantity)], ['Remaining', fmtPlain(t.remaining_quantity)], ['Strategy', a.strategy], ['Setup', t.setup_type],
    ['Session', t.session ? SESSIONS[t.session] : null], ['Timeframe', t.timeframe], ['Market conditions', t.market_conditions],
    ['Plan followed', t.plan_followed], ['Emotion before', t.emotion_before], ['Confidence', t.confidence ? `${t.confidence} / 5` : null],
    ['Impulsive', t.impulsive === null ? null : t.impulsive ? 'Yes' : 'No'], ['Part of plan', t.in_plan === null ? null : t.in_plan ? 'Yes' : 'No'],
  ];
  const changed = (r: AuditRow) => r.action !== 'update' || !r.old_data || !r.new_data ? '' :
    Object.keys(r.new_data).filter((k) => k !== 'updated_at' && JSON.stringify(r.new_data![k]) !== JSON.stringify(r.old_data![k]))
      .map((k) => `${k.replace(/_/g, ' ')}: ${r.old_data![k] ?? '—'} → ${r.new_data![k] ?? '—'}`).join(' · ');

  const saveMark = () => act(async () => {
    const v = parseDec(mark);
    if (!v) throw new Error('Enter the current unrealised P&L as a number.');
    await run(supabase.from('trades').update({ unrealised_pnl: v.toFixed(4), unrealised_at: new Date().toISOString() }).eq('id', t.id));
    await reload(); setMark('');
  });
  const remove = () => act(async () => {
    if (confirm?.kind === 'closure') { await run(supabase.from('trade_closures').delete().eq('id', confirm.id)); await reload(); }
    else { await run(supabase.from('trades').delete().eq('id', t.id)); navigate('/trades'); await reload(); }
  });
  const startFill = () => { const w = zonedParts(new Date(), t.timezone); setFill({ price: new Dec(t.entry_price).toFixed(), date: w.date, time: w.time }); };
  const confirmFill = () => act(async () => {
    const price = parseDec(fill!.price);
    if (!price || price.lte(0)) throw new Error('Enter the price the order was filled at.');
    const at = zonedToUtc(fill!.date, fill!.time, t.timezone);
    if (at.getTime() > Date.now() + 5 * 60000) throw new Error('The fill time is in the future.');
    await run(supabase.from('trades').update({ status: 'open', entry_price: price.toFixed(), opened_at: at.toISOString() }).eq('id', t.id));
    setFill(null); await reload();
  });
  const cancelOrder = () => act(async () => { await run(supabase.from('trades').update({ status: 'cancelled' }).eq('id', t.id)); await reload(); });
  const report = () => act(async () => { (await import('../reports/pdf')).downloadTradeReport(data, t.id, tz); });

  return (
    <>
      <PageHead title={`${a.symbol} · ${a.direction.toUpperCase()}`} sub={`${{ pending: `Pending ${t.order_type} order`, open: 'Open position', partial: 'Partially closed', closed: 'Closed', cancelled: 'Cancelled order' }[a.status]} · ${account.name}`}>
        {a.status === 'pending' && <button className="primary" onClick={startFill}>Mark as filled</button>}
        {a.status === 'pending' && <button className="ghost" disabled={busy} aria-busy={busy} onClick={() => void cancelOrder()}>Cancel order</button>}
        {(a.status === 'open' || a.status === 'partial') && <Link className="btn primary" to={`/close?trade=${t.id}`}>Close</Link>}
        <Link className="btn ghost" to={`/trades/${t.id}/edit`}>Edit</Link>
        <button className="ghost" onClick={() => void report()} disabled={busy} aria-busy={busy}>PDF report</button>
        <button className="ghost danger-text" onClick={() => setConfirm({ kind: 'trade' })}>Delete</button>
      </PageHead>
      <Alert>{error}</Alert>
      <div className="stats">
        <Stat label="Net realised P&L" value={a.status !== 'closed' && a.status !== 'partial' ? '—' : money(t.net_pnl, true)} cls={a.status !== 'closed' && a.status !== 'partial' ? '' : tone(a.net)} />
        <Stat label="Gross / costs" value={a.status !== 'closed' && a.status !== 'partial' ? '—' : money(t.gross_pnl, true)} hint={`Costs ${money(t.total_fees)}`} />
        <Stat label="Planned risk" value={money(t.planned_risk)} hint={`Potential reward ${money(t.potential_reward)}`} />
        <Stat label="Planned R:R" value={a.plannedRR ? `${fmtNum(a.plannedRR)} : 1` : '—'} hint={a.plannedRisk?.gt(0) && a.status === 'closed' ? `Realised ${fmtNum(a.net.div(a.plannedRisk))}R` : undefined} />
        <Stat label="Holding time" value={fmtDuration(a.closedAt ? a.closedAt.getTime() - a.openedAt.getTime() : null)} />
      </div>
      <div className="cols">
        <Card title="Entry">
          <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
          {t.entry_reason && <><h3>Entry justification</h3><p className="prose">{t.entry_reason}</p></>}
          {t.confirmation && <><h3>Technical confirmation</h3><p className="prose">{t.confirmation}</p></>}
        </Card>
        <div>
          <Card title="Closing transactions">
            {!closures.length && <Empty title="Nothing closed yet" />}
            {closures.map((c) => (
              <article className="closure" key={c.id}>
                <header><b>{fmtPlain(c.quantity)} @ {fmtPlain(c.exit_price)}</b><b className={tone(new Dec(c.net_pnl))}>{money(c.net_pnl, true)}</b></header>
                <small>{fmtDateTime(c.closed_at, t.timezone)} · {CLOSE_METHODS[c.close_method]} · {CLOSE_REASONS[c.close_reason]}</small>
                <small>Gross {money(c.gross_pnl, true)} · commission {money(c.commission)} · swap {money(c.swap)} · other {money(c.other_fees)}</small>
                <small>Plan followed: {c.plan_followed ?? '—'} · Exit justified: {c.exit_justified === null ? '—' : c.exit_justified ? 'yes' : 'no'} · After: {c.emotion_after ?? '—'}</small>
                {c.reflection && <p className="prose">{c.reflection}</p>}
                {c.lessons && <p className="prose"><em>Lesson:</em> {c.lessons}</p>}
                <div className="row"><Link to={`/close?edit=${c.id}`}>Edit</Link><button className="link danger-text" onClick={() => setConfirm({ kind: 'closure', id: c.id })}>Delete</button></div>
              </article>
            ))}
          </Card>
          {fill && a.status === 'pending' && (
            <Card title="Mark as filled">
              <p className="note">Enter what actually happened. The position opens at the fill price and enters your statistics. Planned risk stays as saved.</p>
              <div className="grid-form">
                <Field label="Fill price"><input inputMode="decimal" value={fill.price} onChange={(e) => setFill({ ...fill, price: e.target.value })} /></Field>
                <Field label="Fill date"><input type="date" value={fill.date} onChange={(e) => setFill({ ...fill, date: e.target.value })} /></Field>
                <Field label="Fill time"><input type="time" value={fill.time} onChange={(e) => setFill({ ...fill, time: e.target.value })} /></Field>
              </div>
              <div className="row"><button className="primary" disabled={busy} aria-busy={busy} onClick={() => void confirmFill()}>Confirm fill</button><button className="ghost" onClick={() => setFill(null)}>Back</button></div>
            </Card>
          )}
          {(a.status === 'open' || a.status === 'partial') && (
            <Card title="Unrealised valuation">
              <p className="note">No live price feed is connected. Enter your broker's current figure.{t.unrealised_pnl !== null && ` Last: ${money(t.unrealised_pnl, true)} (${fmtDateTime(t.unrealised_at!, tz)}).`}</p>
              <div className="row"><input aria-label="Current unrealised P&L" placeholder={`Unrealised P&L (${account.currency})`} value={mark} onChange={(e) => setMark(e.target.value)} /><button className="ghost" disabled={busy || !mark} aria-busy={busy} onClick={() => void saveMark()}>Update</button></div>
            </Card>
          )}
          <Card title="Behaviour"><TagPicker value={tagIds} onChange={(ids) => void act(async () => { await saveTags(t.id, tagIds, ids); await reload(); })} /></Card>
          <Card title="Journal" aside={<Link to={`/journal?trade=${t.id}`}>Add entry</Link>}>
            {!notes.length && <Empty title="No linked entries" />}
            {notes.map((j) => <article key={j.id} className="closure"><header><b>{j.title}</b><small>{ENTRY_TYPES[j.entry_type]} · {fmtDay(j.entry_date)}</small></header><p className="prose">{j.body}</p></article>)}
          </Card>
        </div>
      </div>
      <Card title="Audit history">
        <Alert>{historyError}</Alert>
        <ol className="audit">{history?.map((r) => <li key={r.id}><time>{fmtDateTime(r.created_at, tz)}</time><b>{r.action} · {r.entity === 'trades' ? 'trade' : 'closing transaction'}</b><span>{changed(r)}</span></li>)}</ol>
      </Card>
      {confirm && <Confirm title={confirm.kind === 'trade' ? 'Delete this trade?' : 'Delete this closing transaction?'}
        message={confirm.kind === 'trade' ? 'The trade and its closing transactions are removed from all statistics. The audit history keeps a record.' : 'The closed quantity returns to the open position and statistics are recalculated.'}
        action="Delete" onConfirm={() => void remove()} onClose={() => setConfirm(null)} />}
    </>
  );
}
