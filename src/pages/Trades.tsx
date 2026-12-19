import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../data/store';
import { Dec, fmtMoney, fmtNum, fmtPlain } from '../lib/finance/money';
import { dayKey, fmtDay, inRange } from '../lib/time';
import { download, toCsv } from '../lib/csv';
import { FilterBar } from '../components/FilterBar';
import { lockedText, usePlan } from '../lib/plan';
import { Card, Empty, Options, PageHead, tone } from '../components/ui';

const PAGE = 25;
export default function Trades() {
  const { data, scoped, range, tz } = useStore();
  const { can } = usePlan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [outcome, setOutcome] = useState('');
  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'opened', dir: -1 });
  const [page, setPage] = useState(0);

  const rows = useMemo(() => {
    const raw = new Map(data.trades.map((t) => [t.id, t]));
    return scoped.map((a) => {
      const t = raw.get(a.id)!;
      const account = data.accounts.find((x) => x.id === a.accountId)!;
      return { a, t, currency: account.currency, account: account.name, opened: t.opened_at, closed: a.closedAt?.toISOString() ?? '' };
    });
  }, [data, scoped]);

  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(({ a, t }) =>
    inRange(dayKey(new Date(t.opened_at), tz), range)
    && (!status || (status === 'active' ? a.status === 'open' || a.status === 'partial' : a.status === status))
    && (!outcome || (a.status === 'closed' && (outcome === 'win' ? a.net.gt(0) : outcome === 'loss' ? a.net.lt(0) : a.net.isZero())))
    && (!symbol || a.symbol === symbol) && (!direction || a.direction === direction)
    && (!needle || [a.symbol, a.strategy, t.setup_type, t.entry_reason, t.market_conditions, t.broker].some((s) => s?.toLowerCase().includes(needle))));

  const keys: Record<string, (r: (typeof rows)[number]) => string | number> = {
    asset: (r) => r.a.symbol, direction: (r) => r.a.direction, entry: (r) => Number(r.t.entry_price), stop: (r) => Number(r.t.stop_loss ?? 0),
    target: (r) => Number(r.t.take_profit ?? 0), size: (r) => Number(r.t.quantity), opened: (r) => r.opened, closed: (r) => r.closed,
    pnl: (r) => r.a.net.toNumber(), rr: (r) => r.a.plannedRR?.toNumber() ?? -1, strategy: (r) => r.a.strategy, status: (r) => r.a.status,
  };
  const sorted = [...filtered].sort((x, y) => { const a = keys[sort.key](x), b = keys[sort.key](y); return (a > b ? 1 : a < b ? -1 : 0) * sort.dir; });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = sorted.slice(current * PAGE, (current + 1) * PAGE);

  const head = [['asset', 'Asset'], ['direction', 'Side'], ['entry', 'Entry'], ['stop', 'Stop'], ['target', 'Target'], ['size', 'Lots'], ['opened', 'Opened'], ['closed', 'Closed'], ['pnl', 'Realised P&L'], ['rr', 'R:R'], ['strategy', 'Strategy'], ['status', 'Status']];
  const exportCsv = () => download('ryke-trades.csv', toCsv([
    ['Asset', 'Account', 'Currency', 'Side', 'Entry', 'Stop', 'Target', 'Quantity', 'Opened (UTC)', 'Closed (UTC)', 'Gross P&L', 'Costs', 'Net P&L', 'Planned R:R', 'Strategy', 'Status'],
    ...sorted.map(({ a, t, currency, account, closed }) => [a.symbol, account, currency, a.direction, fmtPlain(t.entry_price), t.stop_loss && fmtPlain(t.stop_loss), t.take_profit && fmtPlain(t.take_profit), fmtPlain(t.quantity), t.opened_at, closed, a.gross.toFixed(2), a.fees.toFixed(2), a.net.toFixed(2), a.plannedRR?.toFixed(2), a.strategy, a.status]),
  ]), 'text/csv');
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); };

  return (
    <>
      <PageHead title="Trade ledger" sub={`${filtered.length} of ${rows.length} trades · date filter applies to the opening date`}><FilterBar /></PageHead>
      <Card>
        <div className="filters">
          <input type="search" aria-label="Search trades" placeholder="Search asset, strategy, setup, notes…" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
          <select aria-label="Status" value={status} onChange={(e) => reset(setStatus)(e.target.value)}><Options items={{ active: 'Open (incl. partial)', pending: 'Pending orders', partial: 'Partially closed', closed: 'Closed', cancelled: 'Cancelled' }} blank="Any status" /></select>
          <select aria-label="Outcome" value={outcome} onChange={(e) => reset(setOutcome)(e.target.value)}><Options items={{ win: 'Winning', loss: 'Losing', even: 'Break-even' }} blank="Any outcome" /></select>
          <select aria-label="Instrument" value={symbol} onChange={(e) => reset(setSymbol)(e.target.value)}><Options items={Object.fromEntries(data.instruments.map((i) => [i.symbol, i.symbol]))} blank="All instruments" /></select>
          <select aria-label="Direction" value={direction} onChange={(e) => reset(setDirection)(e.target.value)}><Options items={{ buy: 'BUY', sell: 'SELL' }} blank="Buy & sell" /></select>
          <button className="ghost" onClick={exportCsv} disabled={!sorted.length || !can('csv')} title={can('csv') ? undefined : lockedText('csv')}>{can('csv') ? 'Export CSV' : 'Export CSV (Elite)'}</button>
        </div>
        {!visible.length ? <Empty title={rows.length ? 'No trades match these filters' : 'No trades recorded yet'}>{!rows.length && <Link to="/open">Record your first position</Link>}</Empty> : (
          <div className="table-wrap">
            <table className="ledger">
              <thead><tr>{head.map(([k, l]) => (
                <th key={k} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button onClick={() => setSort({ key: k, dir: sort.key === k ? (-sort.dir as 1 | -1) : -1 })}>{l}{sort.key === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button>
                </th>))}</tr></thead>
              <tbody>{visible.map(({ a, t, currency }) => {
                const live = a.status !== 'closed' && a.status !== 'partial';
                const money = live ? '—' : fmtMoney(a.net, currency, true);
                return (
                  <tr key={a.id} onClick={() => navigate(`/trades/${a.id}`)}>
                    <td data-l="Asset"><Link to={`/trades/${a.id}`} onClick={(e) => e.stopPropagation()}>{a.symbol}</Link></td>
                    <td data-l="Side"><span className={`side-tag ${a.direction}`}>{a.direction.toUpperCase()}</span>{t.order_type !== 'market' && <small className="otype"> {t.order_type}</small>}</td>
                    <td data-l="Entry">{fmtPlain(t.entry_price)}</td><td data-l="Stop">{fmtPlain(t.stop_loss)}</td><td data-l="Target">{fmtPlain(t.take_profit)}</td>
                    <td data-l="Lots">{fmtPlain(t.quantity)}</td>
                    <td data-l="Opened">{fmtDay(a.openDay)}</td><td data-l="Closed">{a.closeDay ? fmtDay(a.closeDay) : '—'}</td>
                    <td data-l="Realised P&L" className={live ? '' : tone(a.net)}>{money}</td>
                    <td data-l="R:R">{fmtNum(a.plannedRR && new Dec(a.plannedRR))}</td>
                    <td data-l="Strategy">{a.strategy}</td>
                    <td data-l="Status"><span className={`badge ${a.status}`}>{a.status}</span></td>
                  </tr>);
              })}</tbody>
            </table>
          </div>
        )}
        {pages > 1 && <div className="pager"><button className="ghost" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button><span>Page {current + 1} of {pages}</span><button className="ghost" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button></div>}
      </Card>
    </>
  );
}
