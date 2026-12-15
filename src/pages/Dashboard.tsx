import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../data/store';
import { fmtMoney, fmtNum, fmtPct, fmtPlain, Dec, ZERO, sum } from '../lib/finance/money';
import { disciplineScore } from '../lib/finance/discipline';
import { accountRisk } from '../lib/finance/risk';
import { cumulativeSeries, equitySeries, byInstrument, periodSeries, riskDistribution } from '../lib/finance/series';
import { Period, fmtDay, fmtDuration, periodKey } from '../lib/time';
import { BarChart, Breakdown, LineChart, Sparkline } from '../components/charts';
import { FilterBar } from '../components/FilterBar';
import { Alert, Card, Empty, PageHead, Stat, tone } from '../components/ui';

export default function Dashboard() {
  const { data, analysis: a, accounts, currency, scoped, today } = useStore();
  const [period, setPeriod] = useState<Period>('day');
  const s = a.summary;
  const money = (v: typeof ZERO | null, signed = true) => fmtMoney(v, currency, signed);
  const limits = new Map(data.rules.flatMap((r) => (r.risk_per_trade ? [[r.account_id, new Dec(r.risk_per_trade)] as const] : [])));
  const score = disciplineScore(a.closed, limits);
  const starting = new Map(accounts.map((x) => [x.id, new Dec(x.starting_balance)]));
  const now = new Date();
  const warnings = accounts.flatMap((acc) => {
    const r = accountRisk(acc, data.rules.find((x) => x.account_id === acc.id), scoped, now);
    return [
      r.daily.state === 'breached' ? `${acc.name}: daily loss limit breached.` : r.daily.state === 'warning' ? `${acc.name}: ${r.daily.usedPct!.toFixed(0)}% of the daily loss limit used.` : null,
      r.overall.state === 'breached' ? `${acc.name}: maximum drawdown limit breached.` : r.overall.state === 'warning' ? `${acc.name}: ${r.overall.usedPct!.toFixed(0)}% of the drawdown limit used.` : null,
      r.overTradeLimit ? `${acc.name}: today's trade count is above your limit.` : null,
    ].filter(Boolean) as string[];
  });
  const streak = s.streak.current;
  const all = scoped.flatMap((t) => t.closures);
  const thisPeriod = (p: Period) => sum(all.filter((c) => periodKey(c.day, p) === periodKey(today, p)).map((c) => c.net));
  const spark = cumulativeSeries(a, currency).map((d) => d.value);
  const recent = [...scoped].sort((x, y) => (y.closedAt ?? y.openedAt).getTime() - (x.closedAt ?? x.openedAt).getTime()).slice(0, 6);
  const balanceHistory = data.snapshots.filter((x) => accounts.some((c) => c.id === x.account_id)).sort((x, y) => y.taken_at.localeCompare(x.taken_at)).slice(0, 4);

  return (
    <>
      <PageHead title="Dashboard" sub={`Figures in ${currency}, calculated from your records`}><FilterBar /></PageHead>
      {warnings.map((w) => <Alert kind="warn" key={w}>{w} Check your broker's official figures.</Alert>)}
      {!data.accounts.length && <Card><Empty title="Welcome to your terminal">Start by adding a trading account, then record your first position.</Empty><Link className="btn primary" to="/accounts">Add a trading account</Link></Card>}
      <div className="hero">
        <Stat label="Total realised P&L (net)" value={money(a.realisedNet)} cls={tone(a.realisedNet)} hint={`Gross ${money(a.realisedGross)} · costs ${money(a.fees, false)}`}><Sparkline values={spark} /></Stat>
        <Stat label="Account balance (realised)" value={money(a.balance, false)} hint="All-time: starting balance plus net realised" />
        <Stat label="Unrealised P&L (manual)" value={money(a.unrealised)} cls={tone(a.unrealised)} hint={a.open.length ? `${a.unmarkedOpen} of ${a.open.length} open without a valuation` : 'No open positions'} />
        <Stat label="Discipline score" value={score ? `${score.toFixed(0)} / 100` : '—'} hint={<Link to="/psychology">How this is scored</Link>} />
      </div>
      <div className="stats">
        <Stat label="Gross profit (winners)" value={money(s.grossProfit)} cls={tone(s.grossProfit)} />
        <Stat label="Gross loss (losers)" value={money(s.grossLoss)} cls={tone(s.grossLoss)} />
        <Stat label="Win rate" value={fmtPct(s.winRate)} hint={`${s.wins} won`} />
        <Stat label="Loss rate" value={fmtPct(s.lossRate)} hint={`${s.losses} lost · ${s.breakeven} even`} />
        <Stat label="Profit factor" value={fmtNum(s.profitFactor)} hint={!s.profitFactor && s.total ? 'Undefined: no losing trades' : undefined} />
        <Stat label="Total closed trades" value={s.total} hint={`${a.open.length} open`} />
        <Stat label="Average winner" value={money(s.avgWin)} cls={tone(s.avgWin)} />
        <Stat label="Average loser" value={money(s.avgLoss)} cls={tone(s.avgLoss)} />
        <Stat label="Avg planned reward : risk" value={s.avgPlannedRR ? `${fmtNum(s.avgPlannedRR)} : 1` : '—'} hint={`Target ÷ stop distance, ${s.rrSample} trades`} />
        <Stat label="Maximum drawdown" value={money(a.drawdown.amount, false)} hint={a.drawdown.pct ? `${a.drawdown.pct.toFixed(2)}% from peak` : undefined} />
        <Stat label="Expectancy per trade" value={money(s.expectancy)} cls={tone(s.expectancy)} />
        <Stat label="Average holding time" value={fmtDuration(s.avgHoldMs)} />
        <Stat label="Current streak" value={streak ? `${Math.abs(streak)} ${streak > 0 ? 'win' : 'loss'}${Math.abs(streak) > 1 ? (streak > 0 ? 's' : 'es') : ''}` : '—'} cls={streak > 0 ? 'pos' : streak < 0 ? 'neg' : ''} />
      </div>
      <div className="cols wide-left">
        <Card title="Equity growth"><LineChart data={equitySeries(a, currency)} label="Equity curve" height={270} /></Card>
        <Card title="Performance">
          <div className="periods">{(['day', 'week', 'month', 'year'] as Period[]).map((p) => {
            const v = thisPeriod(p);
            return <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}><span>{p === 'day' ? 'Today' : `This ${p}`}</span><b className={tone(v)}>{money(v)}</b></button>;
          })}</div>
          <BarChart data={periodSeries(a.closures, period, currency).slice(-30)} label={`P&L by ${period}`} height={170} />
        </Card>
      </div>
      <div className="cols">
        <Card title="Open positions" aside={<Link to="/close">Close a trade</Link>}>
          {!a.open.length ? <Empty title="No open positions"><Link to="/open">Open a trade</Link></Empty> : (
            <ul className="rows">{a.open.map((t) => <li key={t.id}><Link to={`/trades/${t.id}`}><span><b>{t.symbol}</b><span className={`side-tag ${t.direction}`}>{t.direction.toUpperCase()}</span></span><small>since {fmtDay(t.openDay)}{t.status === 'partial' ? ' · partial' : ''}</small><b className={tone(t.unrealised)}>{t.unrealised ? money(t.unrealised) : 'Not valued'}</b></Link></li>)}</ul>
          )}
        </Card>
        {a.pending.length > 0 && (
          <Card title="Pending orders" aside={<Link to="/trades">Ledger</Link>}>
            <ul className="rows">{a.pending.map((t) => { const raw = data.trades.find((x) => x.id === t.id)!; return <li key={t.id}><Link to={`/trades/${t.id}`}><span><b>{t.symbol}</b><span className={`side-tag ${t.direction}`}>{t.direction.toUpperCase()} {raw.order_type}</span></span><small>placed {fmtDay(t.openDay)}</small><b>@ {fmtPlain(raw.entry_price)}</b></Link></li>; })}</ul>
          </Card>
        )}
        <Card title="Recent trades" aside={<Link to="/trades">Ledger</Link>}>
          {!recent.length ? <Empty title="No trades yet" /> : (
            <ul className="rows">{recent.map((t) => <li key={t.id}><Link to={`/trades/${t.id}`}><span><b>{t.symbol}</b><span className={`side-tag ${t.direction}`}>{t.direction.toUpperCase()}</span></span><small>{fmtDay(t.closeDay ?? t.openDay)} · {t.status}</small><b className={t.status === 'open' || t.status === 'pending' || t.status === 'cancelled' ? '' : tone(t.net)}>{t.status === 'open' || t.status === 'pending' || t.status === 'cancelled' ? '—' : money(t.net)}</b></Link></li>)}</ul>
          )}
        </Card>
      </div>
      <div className="cols">
        <Card title="Instrument distribution"><Breakdown data={byInstrument(a.closed, currency)} /></Card>
        <Card title="Risk distribution" aside={<small>planned risk ÷ starting balance</small>}><BarChart data={riskDistribution(a.closed, starting)} label="Risk distribution" neutral /></Card>
      </div>
      {balanceHistory.length > 0 && (
        <Card title="Broker-reported balance snapshots" aside={<Link to="/accounts">Manage</Link>}>
          <ul className="rows">{balanceHistory.map((x) => <li key={x.id}><span><b>{accounts.find((c) => c.id === x.account_id)?.name}</b><small>{fmtDay(x.taken_at.slice(0, 10))}</small><b>{fmtMoney(new Dec(x.balance), currency)}</b></span></li>)}</ul>
        </Card>
      )}
    </>
  );
}
