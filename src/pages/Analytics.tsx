import { useStore } from '../data/store';
import { D, Dec, fmtMoney, fmtNum, fmtPct } from '../lib/finance/money';
import * as S from '../lib/finance/series';
import { fmtDuration } from '../lib/time';
import { BarChart, Breakdown, Donut, LineChart } from '../components/charts';
import { FilterBar } from '../components/FilterBar';
import { Card, PageHead, Stat, tone } from '../components/ui';

export default function Analytics() {
  const { analysis: a, accounts, currency } = useStore();
  const s = a.summary, c = a.closed;
  const money = (v: D | null) => fmtMoney(v, currency, true);
  const starting = new Map(accounts.map((x) => [x.id, new Dec(x.starting_balance)]));
  const runs = s.streak.runs.slice(-40).map((r, i) => ({ label: `#${i + 1}`, value: r, display: `${Math.abs(r)} ${r > 0 ? 'won' : 'lost'} in a row` }));
  const avg = [
    { label: 'Average win', value: s.avgWin?.toNumber() ?? 0, display: money(s.avgWin), note: `${s.wins} trades` },
    { label: 'Average loss', value: s.avgLoss?.toNumber() ?? 0, display: money(s.avgLoss), note: `${s.losses} trades` },
  ];
  return (
    <>
      <PageHead title="Analytics" sub={`Realised, net of costs, in ${currency}`}><FilterBar /></PageHead>
      <div className="stats">
        <Stat label="Net realised" value={money(a.realisedNet)} cls={tone(a.realisedNet)} />
        <Stat label="Gross realised" value={money(a.realisedGross)} cls={tone(a.realisedGross)} />
        <Stat label="Win rate" value={fmtPct(s.winRate)} />
        <Stat label="Profit factor" value={fmtNum(s.profitFactor)} />
        <Stat label="Expectancy" value={money(s.expectancy)} cls={tone(s.expectancy)} />
        <Stat label="Avg realised R" value={s.avgRealisedR ? `${fmtNum(s.avgRealisedR)}R` : '—'} hint={`Net ÷ planned risk, ${s.rSample} trades`} />
      </div>
      <Card title="Cumulative equity curve"><LineChart data={S.equitySeries(a, currency)} label="Cumulative equity" height={300} /></Card>
      <Card title="Drawdown" aside={<small>Max {fmtMoney(a.drawdown.amount, currency)}{a.drawdown.pct ? ` · ${a.drawdown.pct.toFixed(2)}%` : ''}</small>}><LineChart data={S.drawdownSeries(a, currency)} label="Drawdown from peak" height={200} negative /></Card>
      <Card title="Daily P&L"><BarChart data={S.periodSeries(a.closures, 'day', currency).slice(-60)} label="Daily P&L" /></Card>
      <div className="cols">
        <Card title="Weekly performance"><BarChart data={S.periodSeries(a.closures, 'week', currency).slice(-26)} label="Weekly P&L" /></Card>
        <Card title="Monthly performance"><BarChart data={S.periodSeries(a.closures, 'month', currency).slice(-24)} label="Monthly P&L" /></Card>
        <Card title="Yearly performance"><BarChart data={S.periodSeries(a.closures, 'year', currency)} label="Yearly P&L" /></Card>
        <Card title="Wins and losses"><Donut wins={s.wins} losses={s.losses} breakeven={s.breakeven} centre={fmtPct(s.winRate, 0)} /></Card>
        <Card title="Average win vs average loss"><Breakdown data={s.total ? avg : []} /></Card>
        <Card title="Winning and losing streaks" aside={<small>Best {s.streak.longestWin} · worst {s.streak.longestLoss}</small>}><BarChart data={runs} label="Consecutive wins and losses" /></Card>
        <Card title="Instrument performance"><Breakdown data={S.byInstrument(c, currency)} /></Card>
        <Card title="Strategy profitability"><Breakdown data={S.byStrategy(c, currency)} /></Card>
        <Card title="By trading session"><Breakdown data={S.bySession(c, currency)} /></Card>
        <Card title="By day of week" aside={<small>day opened</small>}><Breakdown data={S.byWeekday(c, currency)} /></Card>
        <Card title="Holding time" aside={<small>Average {fmtDuration(s.avgHoldMs)}</small>}><Breakdown data={S.byHolding(c, currency)} /></Card>
        <Card title="Risk distribution" aside={<small>% of starting balance</small>}><BarChart data={S.riskDistribution(c, starting)} label="Risk distribution" neutral /></Card>
      </div>
      <Card title="Reward-to-risk distribution" aside={<small>realised result as a multiple of planned risk (R)</small>}><BarChart data={S.rDistribution(c)} label="R multiple distribution" neutral /></Card>
    </>
  );
}
