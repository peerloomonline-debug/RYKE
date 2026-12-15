import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';
import { CLOSE_METHODS, CLOSE_REASONS, Closure, EMOTIONS, Trade } from '../data/types';
import { Dec, fmtMoney, fmtPlain, parseDec, sum } from '../lib/finance/money';
import { closureAmounts, planTrade } from '../lib/finance/trade';
import { fmtDateTime, zonedParts, zonedToUtc } from '../lib/time';
import { fromBool, orNull, useAction, useForm, yesNo } from '../lib/form';
import { Alert, Card, Empty, Field, Options, PageHead, Stat, tone } from '../components/ui';
import { TagPicker, saveTags } from '../components/TagPicker';

export default function CloseTrade() {
  const { data } = useStore();
  const [params, setParams] = useSearchParams();
  const editing = data.closures.find((c) => c.id === params.get('edit'));
  const open = data.trades.filter((t) => t.status === 'open' || t.status === 'partial').sort((a, b) => b.opened_at.localeCompare(a.opened_at));
  const selected = data.trades.find((t) => t.id === (editing?.trade_id ?? params.get('trade'))) ?? open[0];
  const symbol = (t: Trade) => data.instruments.find((i) => i.id === t.instrument_id)?.symbol;

  return (
    <>
      <PageHead title={editing ? 'Edit closing transaction' : 'Close trade'} sub="Record an exit. Close part of a position or all of it." />
      {!selected || (!editing && selected.status === 'closed') && !open.length ? (
        <Card><Empty title="No open positions">Open a trade first, then close it here.</Empty><Link className="btn primary" to="/open">Open a trade</Link></Card>
      ) : (
        <>
          {!editing && (
            <Card title="Open position">
              <select aria-label="Select open trade" value={selected.status === 'closed' ? open[0].id : selected.id} onChange={(e) => setParams({ trade: e.target.value })}>
                {open.map((t) => <option key={t.id} value={t.id}>{symbol(t)} · {t.direction.toUpperCase()} {fmtPlain(t.remaining_quantity)} @ {fmtPlain(t.entry_price)} · opened {fmtDateTime(t.opened_at, t.timezone)}</option>)}
              </select>
            </Card>
          )}
          <ClosingForm key={editing?.id ?? selected.id} trade={!editing && selected.status === 'closed' ? open[0] : selected} editing={editing} />
        </>
      )}
    </>
  );
}

function ClosingForm({ trade, editing }: { trade: Trade; editing?: Closure }) {
  const { data, reload } = useStore();
  const navigate = useNavigate();
  const account = data.accounts.find((a) => a.id === trade.account_id)!;
  const spec = data.specs.find((s) => s.instrument_id === trade.instrument_id) ?? null;
  const others = sum(data.closures.filter((c) => c.trade_id === trade.id && c.id !== editing?.id).map((c) => new Dec(c.quantity)));
  const available = new Dec(trade.quantity).minus(others);
  const initialTags = data.assignments.filter((a) => a.trade_id === trade.id).map((a) => a.tag_id);
  const [tags, setTags] = useState(initialTags);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, act } = useAction();
  const { values: v, bind, set } = useForm(() => {
    const when = zonedParts(editing ? new Date(editing.closed_at) : new Date(), trade.timezone);
    const n = (s?: string) => (s ? new Dec(s).toFixed() : '');
    return {
      quantity: editing ? n(editing.quantity) : available.toFixed(), exit_price: n(editing?.exit_price), date: when.date, time: when.time,
      mode: editing?.pnl_input_mode ?? 'gross', amount: n(editing?.pnl_input_mode === 'net' ? editing.net_pnl : editing?.gross_pnl),
      commission: n(editing?.commission), swap: n(editing?.swap), other: n(editing?.other_fees),
      method: editing?.close_method ?? '', reason: editing?.close_reason ?? '', plan_followed: editing?.plan_followed ?? '',
      justified: fromBool(editing?.exit_justified), emotion_after: editing?.emotion_after ?? '', reflection: editing?.reflection ?? '', lessons: editing?.lessons ?? '',
    } as Record<string, string>;
  });

  const amounts = closureAmounts({ mode: v.mode as 'gross' | 'net', amount: v.amount, commission: v.commission, swap: v.swap, other: v.other });
  const qty = parseDec(v.quantity);
  // Price-based estimate, only when the instrument specification matches the account currency.
  const move = planTrade({ entry: trade.entry_price, quantity: v.quantity, stop: v.exit_price, spec, accountCurrency: account.currency }).risk;
  const exit = parseDec(v.exit_price);
  const estimate = move && exit ? (exit.gte(trade.entry_price) === (trade.direction === 'buy') ? move : move.neg()) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!qty?.gt(0)) found.quantity = 'Enter the quantity closed.';
    else if (qty.gt(available)) found.quantity = `Only ${available.toFixed()} remains open.`;
    if (!exit?.gt(0)) found.exit_price = 'Enter the exit price.';
    if (!amounts) found.amount = 'Enter the realised P&L (use a minus sign for a loss).';
    if (v.commission && !parseDec(v.commission)?.gte(0)) found.commission = 'Enter zero or a positive cost.';
    if (v.other && !parseDec(v.other)?.gte(0)) found.other = 'Enter zero or a positive cost.';
    if (v.swap && !parseDec(v.swap)) found.swap = 'Enter a number.';
    if (!v.method) found.method = 'Choose how the position was closed.';
    if (!v.reason) found.reason = 'Choose the reason.';
    let closedAt: Date | null = null;
    try { closedAt = zonedToUtc(v.date, v.time, trade.timezone); } catch { found.date = 'Enter a valid date and time.'; }
    // The form has minute precision, so compare against the opening minute.
    if (closedAt && closedAt.getTime() < Math.floor(Date.parse(trade.opened_at) / 60000) * 60000) found.date = 'Exit cannot be before the trade was opened.';
    if (closedAt && closedAt.getTime() > Date.now() + 5 * 60000) found.date = 'The exit time is in the future.';
    setErrors(found);
    if (Object.keys(found).length) return;

    await act(async () => {
      const row = {
        trade_id: trade.id, quantity: qty!.toFixed(), exit_price: exit!.toFixed(),
        closed_at: new Date(Math.max(closedAt!.getTime(), Date.parse(trade.opened_at))).toISOString(),
        pnl_input_mode: v.mode, gross_pnl: amounts!.gross.toFixed(4), commission: amounts!.commission.toFixed(4), swap: amounts!.swap.toFixed(4), other_fees: amounts!.other.toFixed(4),
        close_method: v.method, close_reason: v.reason, plan_followed: orNull(v.plan_followed), exit_justified: yesNo(v.justified),
        emotion_after: orNull(v.emotion_after), reflection: orNull(v.reflection), lessons: orNull(v.lessons),
      };
      if (editing) await run(supabase.from('trade_closures').update(row).eq('id', editing.id));
      else await run(supabase.from('trade_closures').insert(row));
      // A manual valuation of the old position size is stale after a partial close.
      if (trade.unrealised_pnl !== null) await run(supabase.from('trades').update({ unrealised_pnl: null, unrealised_at: null }).eq('id', trade.id));
      await saveTags(trade.id, initialTags, tags);
      await reload();
      navigate(`/trades/${trade.id}`);
    });
  }

  return (
    <form onSubmit={submit} noValidate className="trade-form">
      <Card title="Exit">
        <div className="grid-form">
          <Field label="Quantity closed" error={errors.quantity} hint={`${available.toFixed()} open${qty && qty.lt(available) ? ' · this is a partial close' : ''}`}><input inputMode="decimal" {...bind('quantity')} /></Field>
          <Field label="Exit price" error={errors.exit_price}><input inputMode="decimal" {...bind('exit_price')} /></Field>
          <Field label="Exit date" error={errors.date}><input type="date" {...bind('date')} /></Field>
          <Field label={`Exit time (${trade.timezone})`}><input type="time" {...bind('time')} /></Field>
        </div>
      </Card>
      <Card title="Result and costs">
        <div className="segmented wide" role="radiogroup" aria-label="Which P&L figure are you entering?">
          <button type="button" role="radio" aria-checked={v.mode === 'gross'} onClick={() => set('mode', 'gross')}>Enter gross P&L (before costs)</button>
          <button type="button" role="radio" aria-checked={v.mode === 'net'} onClick={() => set('mode', 'net')}>Enter net P&L (costs already deducted)</button>
        </div>
        <div className="grid-form">
          <Field label={`${v.mode === 'gross' ? 'Gross' : 'Net'} realised P&L (${account.currency})`} error={errors.amount} hint={estimate && v.mode === 'gross' ? `From prices and specification: ${fmtMoney(estimate, account.currency, true)}` : undefined}>
            <input inputMode="text" {...bind('amount')} />
          </Field>
          <Field label="Commission" error={errors.commission}><input inputMode="decimal" {...bind('commission')} /></Field>
          <Field label="Swap / overnight" error={errors.swap} hint="Negative if credited to you."><input {...bind('swap')} /></Field>
          <Field label="Other fees" error={errors.other}><input inputMode="decimal" {...bind('other')} /></Field>
        </div>
        <div className="calc" aria-live="polite">
          <Stat label="Gross" value={fmtMoney(amounts?.gross, account.currency, true)} />
          <Stat label="Total costs" value={fmtMoney(amounts?.fees, account.currency)} />
          <Stat label="Final net realised P&L" value={fmtMoney(amounts?.net, account.currency, true)} cls={tone(amounts?.net)} />
        </div>
      </Card>
      <Card title="Review">
        <div className="grid-form">
          <Field label="How was it closed?" error={errors.method}><select {...bind('method')}><Options items={CLOSE_METHODS} blank="Select…" /></select></Field>
          <Field label="Reason" error={errors.reason}><select {...bind('reason')}><Options items={CLOSE_REASONS} blank="Select…" /></select></Field>
          <Field label="Was the original plan followed?"><select {...bind('plan_followed')}><Options items={{ yes: 'Yes', no: 'No', partially: 'Partially' }} blank="Not answered" /></select></Field>
          <Field label="Was the exit justified?"><select {...bind('justified')}><Options items={{ yes: 'Yes', no: 'No' }} blank="Not answered" /></select></Field>
          <Field label="Emotional state after closing"><select {...bind('emotion_after')}><Options items={EMOTIONS} blank="Not recorded" /></select></Field>
          <Field label="Post-trade reflection" wide><textarea rows={3} {...bind('reflection')} maxLength={4000} /></Field>
          <Field label="Lessons learned" wide><textarea rows={2} {...bind('lessons')} maxLength={4000} /></Field>
          <TagPicker value={tags} onChange={setTags} />
        </div>
      </Card>
      <Alert>{error}</Alert>
      {Object.keys(errors).length > 0 && <Alert>Fix the highlighted fields above.</Alert>}
      <div className="actions sticky">
        <button type="button" className="ghost" onClick={() => navigate(-1)}>Cancel</button>
        <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : qty && qty.lt(available) ? 'Record partial close' : 'Close position'}</button>
      </div>
    </form>
  );
}
