import { useMemo } from 'react';
import { useStore } from '../data/store';
import { fmtNum, fmtPct } from '../lib/finance/money';
import { winRateCalc } from '../lib/finance/winrate';
import { useForm } from '../lib/form';
import { Card, Field, PageHead, Stat } from '../components/ui';

export default function WinRate() {
  const { analysis, currency } = useStore();
  const a = analysis.summary;
  const { values: v, bind, setValues } = useForm<Record<string, string>>({ wins: '', losses: '', breakeven: '', avgWin: '', avgLoss: '', target: '50' });
  const r = useMemo(() => winRateCalc(v as never), [v]);
  const fromJournal = () => setValues((p) => ({
    ...p, wins: String(a.wins), losses: String(a.losses), breakeven: String(a.breakeven),
    avgWin: a.avgWin ? a.avgWin.toFixed(2) : '', avgLoss: a.avgLoss ? a.avgLoss.abs().toFixed(2) : '',
  }));
  const e = r.errors;
  return (
    <>
      <PageHead title="Win rate calculator" sub="Work out your win rate, the win rate you need to break even, and your expected result per trade.">
        <button className="ghost" onClick={fromJournal} disabled={!a.total}>Use my journal ({currency})</button>
      </PageHead>
      <div className="cols">
        <Card title="Your trades">
          <div className="grid-form">
            <Field label="Winning trades" error={e.wins}><input inputMode="numeric" {...bind('wins')} /></Field>
            <Field label="Losing trades" error={e.losses}><input inputMode="numeric" {...bind('losses')} /></Field>
            <Field label="Break-even trades" error={e.breakeven}><input inputMode="numeric" {...bind('breakeven')} /></Field>
            <Field label="Target win rate (%)" error={e.target}><input inputMode="decimal" {...bind('target')} /></Field>
            <Field label="Average win (amount)" error={e.avgWin} hint="Optional. Needed for the break-even rate and expectancy."><input inputMode="decimal" {...bind('avgWin')} /></Field>
            <Field label="Average loss (amount)" error={e.avgLoss} hint="Enter as a positive number."><input inputMode="decimal" {...bind('avgLoss')} /></Field>
          </div>
        </Card>
        <Card title="Result">
          <div className="calc">
            <Stat label="Win rate" value={fmtPct(r.winRate)} hint={r.total ? `${r.total} trades` : 'Enter your trades'} />
            <Stat label="Win rate excl. break-even" value={fmtPct(r.winRateExBreakeven)} />
            <Stat label="Loss rate" value={fmtPct(r.lossRate)} />
            <Stat label="Reward : risk" value={r.rr ? `${fmtNum(r.rr)} : 1` : '—'} />
            <Stat label="Break-even win rate" value={fmtPct(r.breakevenWinRate)} hint={r.rr && r.winRate ? (r.winRate.gte(r.breakevenWinRate!) ? 'You are above it' : 'You are below it') : undefined} />
            <Stat label="Expectancy per trade" value={r.expectancy ? `${fmtNum(r.expectancy)} ${currency}` : '—'} cls={r.expectancy ? (r.expectancy.gt(0) ? 'pos' : r.expectancy.lt(0) ? 'neg' : '') : ''} />
            <Stat label="Straight wins to reach target" value={r.winsToTarget === null ? '—' : r.winsToTarget === 0 ? 'Already there' : String(r.winsToTarget)} />
          </div>
          <p className="note">Win rate on its own says little: a 40% win rate is profitable at 2 : 1 reward to risk, and a 70% win rate can lose money if the losses are large. Past results do not predict future ones.</p>
        </Card>
      </div>
    </>
  );
}
