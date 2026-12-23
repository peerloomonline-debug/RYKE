import { FormEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';
import { CATEGORIES, EMOTIONS, SESSIONS } from '../data/types';
import { InstrumentSpec, planTrade, validatePosition, Direction } from '../lib/finance/trade';
import { Dec, fmtMoney, fmtNum, parseDec } from '../lib/finance/money';
import { zonedParts, zonedToUtc } from '../lib/time';
import { fromBool, orNull, useAction, useForm, yesNo } from '../lib/form';
import { Alert, Card, Empty, Field, Options, PageHead, Stat } from '../components/ui';
import { TagPicker, saveTags } from '../components/TagPicker';

const zones = (): string[] => ['UTC', ...((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [])].filter((z, i, a) => a.indexOf(z) === i);
const NEW = '__new';

export default function TradeForm() {
  const { id } = useParams();
  const { data, tz, reload } = useStore();
  const navigate = useNavigate();
  const existing = data.trades.find((t) => t.id === id);
  const accounts = data.accounts.filter((a) => !a.archived || a.id === existing?.account_id);
  const initialTags = data.assignments.filter((a) => a.trade_id === id).map((a) => a.tag_id);
  const [tags, setTags] = useState(initialTags);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { busy, error, act } = useAction();
  const { values: v, bind, set } = useForm(() => {
    const zone = existing?.timezone ?? tz;
    const when = zonedParts(existing ? new Date(existing.opened_at) : new Date(), zone);
    const plain = (s: string | null | undefined) => (s ? new Dec(s).toFixed() : '');
    return {
      account_id: existing?.account_id ?? accounts[0]?.id ?? '', instrument_id: existing?.instrument_id ?? data.instruments[0]?.id ?? NEW,
      symbol: '', category: 'forex', contract_size: '', quote_currency: '', tick_size: '', tick_value: '', tick_value_currency: '',
      direction: existing?.direction ?? 'buy', order_type: existing?.order_type ?? 'market', broker: existing?.broker ?? '', date: when.date, time: when.time, timezone: zone,
      entry: plain(existing?.entry_price), quantity: plain(existing?.quantity), stop: plain(existing?.stop_loss), target: plain(existing?.take_profit),
      risk: plain(existing?.planned_risk),
      strategy: data.strategies.find((s) => s.id === existing?.strategy_id)?.name ?? '', setup_type: existing?.setup_type ?? '',
      session: existing?.session ?? '', timeframe: existing?.timeframe ?? '', market_conditions: existing?.market_conditions ?? '',
      entry_reason: existing?.entry_reason ?? '', confirmation: existing?.confirmation ?? '', plan_followed: existing?.plan_followed ?? '',
      emotion_before: existing?.emotion_before ?? '', confidence: existing?.confidence ? String(existing.confidence) : '',
      impulsive: fromBool(existing?.impulsive), in_plan: fromBool(existing?.in_plan),
    } as Record<string, string>;
  });

  if (id && !existing) return <Empty title="Trade not found"><Link to="/trades">Back to the ledger</Link></Empty>;
  if (!accounts.length) return (<><PageHead title="Open trade" /><Card><Empty title="Create a trading account first">Positions are recorded against an account and its currency.</Empty><Link className="btn primary" to="/accounts">Add an account</Link></Card></>);

  const account = accounts.find((a) => a.id === v.account_id) ?? accounts[0];
  const isNew = v.instrument_id === NEW;
  const spec: InstrumentSpec | null = isNew
    ? { contract_size: orNull(v.contract_size), quote_currency: orNull(v.quote_currency)?.toUpperCase() ?? null, tick_size: orNull(v.tick_size), tick_value: orNull(v.tick_value), tick_value_currency: orNull(v.tick_value_currency)?.toUpperCase() ?? null }
    : data.specs.find((s) => s.instrument_id === v.instrument_id) ?? null;
  const plan = planTrade({ entry: v.entry, quantity: v.quantity, stop: v.stop, target: v.target, spec, accountCurrency: account.currency });
  const risk = parseDec(v.risk) ?? plan.risk;
  // Reward always keeps the price-based ratio with the risk shown, including when risk is overridden by hand.
  const reward = risk && plan.rewardRisk ? risk.times(plan.rewardRisk) : plan.reward;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validatePosition({ direction: v.direction as Direction, entry: v.entry, quantity: v.quantity, stop: v.stop, target: v.target });
    if (isNew && !v.symbol.trim()) found.symbol = 'Enter the instrument symbol.';
    for (const k of ['quote_currency', 'tick_value_currency']) if (isNew && v[k] && !/^[A-Za-z]{3}$/.test(v[k])) found[k] = 'Use a 3-letter currency code.';
    for (const k of ['contract_size', 'tick_size', 'tick_value']) if (isNew && v[k] && !parseDec(v[k])?.gt(0)) found[k] = 'Enter a number above zero.';
    if (v.risk && (!parseDec(v.risk) || parseDec(v.risk)!.lt(0))) found.risk = 'Enter a positive amount.';
    let openedAt: Date | null = null;
    try { openedAt = zonedToUtc(v.date, v.time, v.timezone); } catch { found.date = 'Enter a valid date and time.'; }
    if (openedAt && openedAt.getTime() > Date.now() + 5 * 60000) found.date = 'The opening time is in the future.';
    setErrors(found);
    if (Object.keys(found).length) return;

    await act(async () => {
      let instrumentId = v.instrument_id;
      if (isNew) {
        const symbol = v.symbol.trim().toUpperCase();
        const known = data.instruments.find((i) => i.symbol === symbol);
        if (known) instrumentId = known.id;
        else {
          const row = await run(supabase.from('instruments').insert({ symbol, category: v.category }).select('id').single());
          instrumentId = row!.id;
          if (spec && Object.values(spec).some(Boolean)) await run(supabase.from('instrument_specifications').insert({ instrument_id: instrumentId, ...spec }));
        }
      }
      let strategyId: string | null = null;
      const name = v.strategy.trim();
      if (name) strategyId = data.strategies.find((s) => s.name.toLowerCase() === name.toLowerCase())?.id
        ?? (await run(supabase.from('strategies').insert({ name }).select('id').single()))!.id;
      const row = {
        account_id: account.id, instrument_id: instrumentId, strategy_id: strategyId, direction: v.direction, order_type: v.order_type,
        ...(v.order_type !== 'market' && (!existing || existing.status === 'pending') ? { status: 'pending' } : {}), broker: orNull(v.broker),
        opened_at: openedAt!.toISOString(), timezone: v.timezone, entry_price: v.entry.trim(), quantity: v.quantity.trim(),
        stop_loss: orNull(v.stop), take_profit: orNull(v.target),
        planned_risk: risk ? risk.toFixed(4) : null, potential_reward: reward ? reward.toFixed(4) : null,
        setup_type: orNull(v.setup_type), session: orNull(v.session), timeframe: orNull(v.timeframe), market_conditions: orNull(v.market_conditions),
        entry_reason: orNull(v.entry_reason), confirmation: orNull(v.confirmation), plan_followed: orNull(v.plan_followed),
        emotion_before: orNull(v.emotion_before), confidence: v.confidence ? Number(v.confidence) : null, impulsive: yesNo(v.impulsive), in_plan: yesNo(v.in_plan),
      };
      const saved = existing
        ? await run(supabase.from('trades').update(row).eq('id', existing.id).select('id').single())
        : await run(supabase.from('trades').insert(row).select('id').single());
      await saveTags(saved!.id, initialTags, tags);
      await reload();
      navigate(`/trades/${saved!.id}`);
    });
  }

  const pending = v.order_type !== 'market';
  const kind = pending ? `${v.direction} ${v.order_type}` : v.direction;
  const lockType = !!existing && existing.status !== 'pending';
  const priceLabel = v.order_type === 'limit' ? 'Limit price' : v.order_type === 'stop' ? 'Stop price' : 'Entry price';
  return (
    <>
      <PageHead title={existing ? 'Edit trade' : 'New trade'} sub={existing ? 'Changes are recorded in the audit history.' : pending ? 'A pending order stays outside your statistics until you mark it as filled.' : 'Just the essentials. Everything else is optional.'} />
      <form onSubmit={submit} noValidate className="trade-form">
        <Card title={kind.replace(/^./, (c) => c.toUpperCase())}>
          <div className="segmented wide order-type" role="radiogroup" aria-label="Order type">
            {([['market', 'Market'], ['limit', 'Limit'], ['stop', 'Stop']] as const).map(([k, l]) => <button type="button" role="radio" aria-checked={v.order_type === k} key={k} disabled={lockType} onClick={() => set('order_type', k)}>{l}</button>)}
          </div>
          <div className="segmented wide" role="radiogroup" aria-label="Direction">
            {(['buy', 'sell'] as const).map((d) => <button type="button" role="radio" aria-checked={v.direction === d} key={d} className={d} onClick={() => set('direction', d)}>{d.toUpperCase()}</button>)}
          </div>
          <div className="grid-form">
            <Field label="Instrument"><select {...bind('instrument_id')}>{data.instruments.map((i) => <option key={i.id} value={i.id}>{i.symbol}</option>)}<option value={NEW}>+ New instrument</option></select></Field>
            {isNew && <Field label="Symbol" error={errors.symbol}><input {...bind('symbol')} placeholder="XAUUSD" maxLength={30} autoFocus /></Field>}
            {accounts.length > 1 && <Field label="Account"><select {...bind('account_id')}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</select></Field>}
            <Field label={priceLabel} error={errors.entry}><input inputMode="decimal" {...bind('entry')} /></Field>
            <Field label="Lot size" error={errors.quantity}><input inputMode="decimal" {...bind('quantity')} /></Field>
            <Field label="Stop loss" error={errors.stop}><input inputMode="decimal" {...bind('stop')} /></Field>
            <Field label="Take profit" error={errors.target}><input inputMode="decimal" {...bind('target')} /></Field>
          </div>
          <div className="calc" aria-live="polite">
            <Stat label="Reward : risk" value={plan.rewardRisk ? `${fmtNum(plan.rewardRisk)} : 1` : '—'} />
            <Stat label="Planned risk" value={fmtMoney(risk, account.currency)} cls={risk ? 'neg' : ''} />
            <Stat label="Potential reward" value={fmtMoney(reward, account.currency)} cls={reward ? 'pos' : ''} />
          </div>
        </Card>
        <details className="more">
          <summary>Add context <small>optional</small></summary>
          <div className="grid-form">
            <Field label="Strategy"><input {...bind('strategy')} list="strategies" maxLength={80} /></Field>
            <datalist id="strategies">{data.strategies.map((s) => <option key={s.id} value={s.name} />)}</datalist>
            <Field label="Why this trade?" wide><textarea rows={2} {...bind('entry_reason')} maxLength={4000} /></Field>
            <Field label="How do you feel?"><select {...bind('emotion_before')}><Options items={EMOTIONS} blank="Skip" /></select></Field>
            <Field label="Confidence"><select {...bind('confidence')}><Options items={{ 1: '1 · Very low', 2: '2 · Low', 3: '3 · Moderate', 4: '4 · High', 5: '5 · Very high' }} blank="Skip" /></select></Field>
            <TagPicker value={tags} onChange={setTags} />
          </div>
        </details>
        <details className="more">
          <summary>Advanced <small>time, risk override, setup, new-instrument specs</small></summary>
          <div className="grid-form">
            <Field label={pending ? 'Order placed (date)' : 'Trade date'} error={errors.date}><input type="date" required {...bind('date')} /></Field>
            <Field label="Time"><input type="time" required {...bind('time')} /></Field>
            <Field label="Time zone"><select {...bind('timezone')}>{[...new Set([v.timezone, ...zones()])].map((z) => <option key={z}>{z}</option>)}</select></Field>
            <Field label={`Planned risk (${account.currency})`} error={errors.risk} hint={plan.risk ? 'Blank uses the calculated value.' : 'Enter it, or add contract specifications.'}><input inputMode="decimal" {...bind('risk')} placeholder={plan.risk?.toFixed(2) ?? ''} /></Field>
            <Field label="Broker / prop firm"><input {...bind('broker')} placeholder={account.broker ?? ''} maxLength={80} /></Field>
            <Field label="Setup type"><input {...bind('setup_type')} maxLength={80} placeholder="Break and retest" /></Field>
            <Field label="Session"><select {...bind('session')}><Options items={SESSIONS} blank="Skip" /></select></Field>
            <Field label="Timeframe"><select {...bind('timeframe')}><Options items={Object.fromEntries(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'].map((x) => [x, x]))} blank="Skip" /></select></Field>
            <Field label="Market conditions" wide><input {...bind('market_conditions')} maxLength={500} /></Field>
            <Field label="Technical confirmation" wide><textarea rows={2} {...bind('confirmation')} maxLength={4000} /></Field>
            <Field label="Plan followed?"><select {...bind('plan_followed')}><Options items={{ yes: 'Yes', no: 'No', partially: 'Partially' }} blank="Skip" /></select></Field>
            <Field label="Impulsive entry?"><select {...bind('impulsive')}><Options items={{ no: 'No', yes: 'Yes' }} blank="Skip" /></select></Field>
            <Field label="Part of the plan?"><select {...bind('in_plan')}><Options items={{ yes: 'Yes', no: 'No' }} blank="Skip" /></select></Field>
            {isNew && <>
              <p className="note wide">New instrument specifications (from your broker). Money risk and exposure are only calculated when provided.</p>
              <Field label="Category"><select {...bind('category')}><Options items={CATEGORIES} /></select></Field>
              <Field label="Contract size" error={errors.contract_size}><input inputMode="decimal" {...bind('contract_size')} /></Field>
              <Field label="Quote currency" error={errors.quote_currency}><input {...bind('quote_currency')} maxLength={3} placeholder="USD" /></Field>
              <Field label="Tick size" error={errors.tick_size}><input inputMode="decimal" {...bind('tick_size')} /></Field>
              <Field label="Tick value per lot" error={errors.tick_value}><input inputMode="decimal" {...bind('tick_value')} /></Field>
              <Field label="Tick value currency" error={errors.tick_value_currency}><input {...bind('tick_value_currency')} maxLength={3} /></Field>
            </>}
          </div>
        </details>
        <Alert>{error}</Alert>
        {Object.keys(errors).length > 0 && <Alert>Fix the highlighted fields above.</Alert>}
        <div className="actions sticky">
          <button type="button" className="ghost" onClick={() => navigate(-1)}>Cancel</button>
          <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : pending ? 'Place order' : 'Open position'}</button>
        </div>
      </form>
    </>
  );
}
