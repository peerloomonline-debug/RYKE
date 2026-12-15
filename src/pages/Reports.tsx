import { FormEvent } from 'react';
import { useStore } from '../data/store';
import { addDays, dayKey, fmtDay, weekStart } from '../lib/time';
import { useAction, useForm } from '../lib/form';
import { Alert, Card, Field, Options, PageHead } from '../components/ui';

const TYPES = { complete: 'Complete performance report', monthly: 'Monthly report', weekly: 'Weekly report', custom: 'Custom date range', account: 'Account report', trade: 'Individual trade report' };

export default function Reports() {
  const { data, tz, today, currencies } = useStore();
  const trades = [...data.trades].sort((a, b) => b.opened_at.localeCompare(a.opened_at));
  const { values: v, bind } = useForm<Record<string, string>>({
    type: 'complete', account: 'all', currency: currencies[0] ?? 'USD', month: today.slice(0, 7), week: today, from: `${today.slice(0, 7)}-01`, to: today, trade: trades[0]?.id ?? '',
  });
  const { busy, error, act } = useAction();
  const accountId = v.type === 'account' && v.account === 'all' ? data.accounts[0]?.id ?? 'all' : v.account;
  const generate = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      if (!data.accounts.length) throw new Error('Add a trading account and some trades first.');
      const pdf = await import('../reports/pdf');
      if (v.type === 'trade') {
        if (!v.trade) throw new Error('There are no trades to report on yet.');
        pdf.downloadTradeReport(data, v.trade, tz);
        return;
      }
      let range: { from: string | null; to: string | null } = { from: null, to: null };
      if (v.type === 'monthly') {
        const [y, m] = v.month.split('-').map(Number);
        range = { from: `${v.month}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
      } else if (v.type === 'weekly') {
        const start = weekStart(v.week);
        range = { from: start, to: addDays(start, 6) };
      } else if (v.type === 'custom') {
        if (!v.from || !v.to || v.from > v.to) throw new Error('Choose a valid date range.');
        range = { from: v.from, to: v.to };
      }
      pdf.downloadPerformanceReport(data, { title: TYPES[v.type as keyof typeof TYPES], accountId, currency: v.currency, range, tz, generatedOn: dayKey(new Date(), tz) });
    });
  };
  return (
    <>
      <PageHead title="Reports" sub="Vector PDF reports built in your browser from your own records." />
      <Card title="Generate a report">
        <form onSubmit={generate}>
          <div className="grid-form">
            <Field label="Report type"><select {...bind('type')}><Options items={TYPES} /></select></Field>
            {v.type !== 'trade' && <Field label="Account"><select value={accountId} onChange={bind('account').onChange}>{v.type !== 'account' && <option value="all">All accounts</option>}{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</select></Field>}
            {v.type !== 'trade' && accountId === 'all' && currencies.length > 1 && <Field label="Currency"><select {...bind('currency')}><Options items={Object.fromEntries(currencies.map((c) => [c, c]))} /></select></Field>}
            {v.type === 'monthly' && <Field label="Month"><input type="month" {...bind('month')} /></Field>}
            {v.type === 'weekly' && <Field label="Any day in the week" hint={v.week ? `Week of ${fmtDay(weekStart(v.week))}` : undefined}><input type="date" {...bind('week')} /></Field>}
            {v.type === 'custom' && <><Field label="From"><input type="date" {...bind('from')} /></Field><Field label="To"><input type="date" {...bind('to')} /></Field></>}
            {v.type === 'trade' && <Field label="Trade" wide><select {...bind('trade')}>{trades.map((t) => <option key={t.id} value={t.id}>{data.instruments.find((i) => i.id === t.instrument_id)?.symbol} {t.direction.toUpperCase()} · {fmtDay(dayKey(new Date(t.opened_at), tz))} · {t.status}</option>)}</select></Field>}
          </div>
          <Alert>{error}</Alert>
          <div className="actions"><button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Building…' : 'Download PDF'}</button></div>
        </form>
      </Card>
    </>
  );
}
