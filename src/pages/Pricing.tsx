import { useState } from 'react';
import { Link } from 'react-router-dom';
import { brand } from '../config/brand';
import { CURRENCY, DISCOUNT_PCT, Interval, PLANS, Plan, YEARLY_DISCOUNT_PCT, priceFor } from '../config/plans';
import { usePlan } from '../lib/plan';
import { PageHead } from '../components/ui';
import { Shell } from './Legal';

function Table() {
  const [interval, setInterval] = useState<Interval>('monthly');
  const { plan: current, enforced } = usePlan();
  const mail = (p: Plan) => `mailto:${brand.contactEmail}?subject=${encodeURIComponent(`RYKE ${p.name} (${interval})`)}&body=${encodeURIComponent('Please tell me when online checkout opens.')}`;
  return (
    <>
      <div className="seg" role="group" aria-label="Billing period">
        <button type="button" aria-pressed={interval === 'monthly'} onClick={() => setInterval('monthly')}>Monthly</button>
        <button type="button" aria-pressed={interval === 'yearly'} onClick={() => setInterval('yearly')}>Yearly <em>extra {YEARLY_DISCOUNT_PCT}% off</em></button>
      </div>
      <div className="plans">
        {PLANS.map((p) => {
          const pr = priceFor(p.monthly, interval);
          const mine = enforced && current?.id === p.id;
          return (
            <article key={p.id} className={`plan${p.popular ? ' popular' : ''}`} aria-label={`${p.name} plan`}>
              {p.popular && <span className="badge">Most popular</span>}
              <h2>{p.name}</h2>
              <p className="tag">{p.tagline}</p>
              <p className="price"><s aria-label={`was ${pr.list} ${CURRENCY}`}>${pr.list}</s><b>${pr.pay}</b><small>/ {interval === 'monthly' ? 'month' : 'year'}</small></p>
              <p className="hint">{DISCOUNT_PCT}% launch discount included{interval === 'yearly' && pr.saveVsMonthly ? ` · $${pr.perMonth}/mo · you save $${pr.saveVsMonthly} vs 12 monthly payments` : ''}</p>
              <ul>{p.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
              {mine ? <span className="current">Your current plan</span> : <a className="primary" href={mail(p)}>Notify me when checkout opens</a>}
            </article>
          );
        })}
      </div>
      <p className="note">Prices in {CURRENCY}. Online checkout is not switched on yet, so nothing can be charged and no card details are collected here. Until it opens, every feature stays available. Taxes may apply. Trading carries a high risk of loss; RYKE is a journal, not financial advice.</p>
    </>
  );
}

export function PricingPublic() {
  return <Shell wide title="Plans and pricing" intro={`Three plans. ${DISCOUNT_PCT}% launch discount on every plan, and ${YEARLY_DISCOUNT_PCT}% off again when you pay yearly.`}><Table /><p><Link to="/faq">Read the FAQ</Link> · <Link to="/support">Contact support</Link> · <Link to="/">Open the app</Link></p></Shell>;
}
export default function Plans() {
  return <><PageHead title="Plans" sub={`${DISCOUNT_PCT}% launch discount on every plan; ${YEARLY_DISCOUNT_PCT}% off again when paid yearly.`} /><Table /></>;
}
