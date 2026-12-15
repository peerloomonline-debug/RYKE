import { useStore } from '../data/store';
import { D, Dec, fmtMoney, fmtPct } from '../lib/finance/money';
import { DEDUCTIONS, OVER_RISK_POINTS, TAG_POINTS, disciplineScore } from '../lib/finance/discipline';
import { ATrade, groupBy, summarise } from '../lib/finance/metrics';
import { periodKey, fmtDay, dayKey } from '../lib/time';
import { BarChart, Breakdown } from '../components/charts';
import { FilterBar } from '../components/FilterBar';
import { Card, Empty, PageHead, Stat, tone } from '../components/ui';

export default function Psychology() {
  const { data, analysis: a, currency, accounts } = useStore();
  const closed = a.closed;
  const limits = new Map(data.rules.flatMap((r) => (r.risk_per_trade ? [[r.account_id, new Dec(r.risk_per_trade)] as const] : [])));
  const score = disciplineScore(closed, limits);
  const raw = new Map(data.trades.map((t) => [t.id, t]));
  const money = (v: D | null) => fmtMoney(v, currency, true);
  const breakdown = (key: (t: ATrade) => string) => groupBy(closed, key).map((g) => ({
    label: g.label, value: g.avg?.toNumber() ?? 0, display: `${money(g.avg)} avg`, note: `${g.count} trades · ${g.winRate?.toFixed(0) ?? 0}% wins`,
  }));
  const months = [...new Set(closed.map((t) => periodKey(t.closeDay!, 'month')))].sort();
  const trend = months.map((m) => {
    const v = disciplineScore(closed.filter((t) => periodKey(t.closeDay!, 'month') === m), limits)!;
    return { label: fmtDay(m), value: Number(v.toFixed(1)), display: `${v.toFixed(0)} / 100` };
  });
  // Days on which a configured daily loss limit was reached, per account.
  const limitDays = accounts.flatMap((acc) => {
    const rule = data.rules.find((r) => r.account_id === acc.id);
    if (!rule?.daily_loss_limit) return [];
    const net = new Map<string, D>();
    for (const t of a.closed.concat(a.open).filter((x) => x.accountId === acc.id)) for (const c of t.closures) {
      const k = dayKey(c.at, rule.day_timezone);
      net.set(k, (net.get(k) ?? new Dec(0)).plus(c.net));
    }
    return [...net].filter(([, v]) => v.neg().gte(rule.daily_loss_limit!));
  }).length;
  const overRisk = closed.filter((t) => t.plannedRisk && limits.get(t.accountId) && t.plannedRisk.gt(limits.get(t.accountId)!)).length;

  return (
    <>
      <PageHead title="Psychology & discipline" sub="A self-review tool built from your own answers. It is not a psychological assessment."><FilterBar /></PageHead>
      <div className="stats">
        <Stat label="Discipline score" value={score ? `${score.toFixed(0)} / 100` : '—'} hint={`${closed.length} closed trades`} />
        <Stat label="Entries off-plan" value={closed.filter((t) => t.planFollowed === 'no' || t.inPlan === false).length} />
        <Stat label="Impulsive entries" value={closed.filter((t) => t.impulsive).length} />
        <Stat label="Trades over risk target" value={overRisk} />
        <Stat label="Days at daily loss limit" value={limitDays} />
        <Stat label="Unanswered plan question" value={closed.filter((t) => !t.planFollowed).length} hint="Not penalised" />
      </div>
      <Card title="Behaviour and outcomes" aside={<small>A correlation in your records, not proof of cause</small>}>
        {!closed.length ? <Empty title="Close some trades to see patterns" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Observation</th><th>Trades</th><th>Win rate</th><th>Win rate without</th><th>Net result</th><th>Average</th></tr></thead>
            <tbody>{data.tags.map((tag) => {
              const tagged = closed.filter((t) => t.tags.includes(tag.code)), s = summarise(tagged), rest = summarise(closed.filter((t) => !t.tags.includes(tag.code)));
              return <tr key={tag.id}><td data-l="Observation">{tag.label}</td><td data-l="Trades">{s.total}</td><td data-l="Win rate">{fmtPct(s.winRate)}</td><td data-l="Without">{fmtPct(rest.winRate)}</td><td data-l="Net" className={tone(s.net)}>{s.total ? money(s.net) : '—'}</td><td data-l="Average">{s.total ? money(s.net.div(s.total)) : '—'}</td></tr>;
            })}</tbody>
          </table></div>
        )}
      </Card>
      <div className="cols">
        <Card title="Plan followed"><Breakdown data={breakdown((t) => ({ yes: 'Followed', no: 'Not followed', partially: 'Partially' } as Record<string, string>)[t.planFollowed ?? ''] ?? 'Not answered')} /></Card>
        <Card title="Impulsive or planned"><Breakdown data={breakdown((t) => (t.impulsive === null ? 'Not answered' : t.impulsive ? 'Impulsive' : 'Deliberate'))} /></Card>
        <Card title="Emotion before entry"><Breakdown data={breakdown((t) => raw.get(t.id)!.emotion_before ?? 'Not recorded')} /></Card>
        <Card title="Confidence level"><Breakdown data={breakdown((t) => (raw.get(t.id)!.confidence ? `Level ${raw.get(t.id)!.confidence}` : 'Not recorded'))} /></Card>
      </div>
      <Card title="Discipline score by month"><BarChart data={trend} label="Monthly discipline score" neutral /></Card>
      <Card title="How the score works">
        <p className="prose">Every closed trade starts at 100. Points are deducted as below, with a floor of 0. Your score is the average across the trades in view. Unanswered questions deduct nothing, so answer them honestly for a meaningful figure.</p>
        <ul className="formula">
          {DEDUCTIONS.map((d) => <li key={d.key}><span>{d.label}</span><b>−{d.points}</b></li>)}
          <li><span>Planned risk above the account's risk-per-trade target</span><b>−{OVER_RISK_POINTS}</b></li>
          <li><span>Each behaviour observation tagged</span><b>−{TAG_POINTS}</b></li>
        </ul>
      </Card>
    </>
  );
}
