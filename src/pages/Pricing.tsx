import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { CURRENCY, DISCOUNT_PCT, Interval, PLANS, Plan, YEARLY_DISCOUNT_PCT, priceFor } from '../config/plans';
import { usePlan } from '../lib/plan';
import { PageHead } from '../components/ui';
import { Shell } from './Legal';

type Reply = { ok: boolean; error?: string; url?: string; status?: string };
/** Never waits forever: gives up after 20 seconds with a clear message. */
async function call(body: Record<string, string>): Promise<Reply> {
  const timeout = new Promise<Reply>((resolve) => setTimeout(() => resolve({ ok: false, error: 'This is taking longer than expected. Check your connection and try again.' }), 20_000));
  const request = supabase.functions.invoke('payments', { body }).then(({ data, error }): Reply => (error || !data ? { ok: false, error: 'The payment service could not be reached. Please try again.' } : (data as Reply)), (): Reply => ({ ok: false, error: 'The payment service could not be reached. Please try again.' }));
  return Promise.race([request, timeout]);
}

function Table({ signedIn = false }: { signedIn?: boolean }) {
  const [interval, setInterval] = useState<Interval>('monthly');
  const { subscribed, renews, refresh } = usePlan();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);
  const ref = params.get('reference') ?? params.get('trxref');
  useEffect(() => { // Paystack sends people back here with ?reference=...
    if (!signedIn || !ref) return;
    let live = true;
    setMsg({ kind: 'ok', text: 'Confirming your payment…' });
    void call({ action: 'verify', reference: ref }).then(async (r) => {
      if (!live) return;
      if (r.ok && r.status === 'success') { await refresh(); setMsg({ kind: 'ok', text: 'Payment confirmed. Your plan is active.' }); }
      else if (r.ok) setMsg({ kind: 'bad', text: `Payment status: ${r.status}. If you were charged, contact support with your email address.` });
      else setMsg({ kind: 'bad', text: r.error ?? 'Could not confirm the payment.' });
      setParams({}, { replace: true });
    });
    return () => { live = false; };
  }, [ref, signedIn, refresh, setParams]);
  async function subscribe(p: Plan) {
    setBusy(p.id); setMsg(null);
    const r = await call({ action: 'checkout', plan: p.id, interval });
    if (r.ok && r.url) { window.location.assign(r.url); return; }
    setMsg({ kind: 'bad', text: r.error ?? 'Could not start the payment.' }); setBusy(null);
  }
  useEffect(() => { // coming back with the browser's Back button must not leave a spinner behind
    const reset = () => setBusy(null);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  return (
    <>
      {msg && <p role="status" className={`banner ${msg.kind}`}>{msg.text}</p>}
      <div className="seg" role="group" aria-label="Billing period">
        <button type="button" aria-pressed={interval === 'monthly'} onClick={() => setInterval('monthly')}>Monthly</button>
        <button type="button" aria-pressed={interval === 'yearly'} onClick={() => setInterval('yearly')}>Yearly <em>extra {YEARLY_DISCOUNT_PCT}% off</em></button>
      </div>
      <div className="plans">
        {PLANS.map((p) => {
          const pr = priceFor(p.monthly, interval);
          const mine = subscribed?.id === p.id;
          return (
            <article key={p.id} className={`plan${p.popular ? ' popular' : ''}`} aria-label={`${p.name} plan`}>
              {p.popular && <span className="badge">Most popular</span>}
              <h2>{p.name}</h2>
              <p className="tag">{p.tagline}</p>
              <p className="price"><s aria-label={`was ${pr.list} ${CURRENCY}`}>${pr.list}</s><b>${pr.pay}</b><small>/ {interval === 'monthly' ? 'month' : 'year'}</small></p>
              <p className="hint">{DISCOUNT_PCT}% launch discount included{interval === 'yearly' && pr.saveVsMonthly ? ` · $${pr.perMonth}/mo · you save $${pr.saveVsMonthly} vs 12 monthly payments` : ''}</p>
              <ul>{p.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
              {mine && <span className="current">Your current plan{renews ? ` · until ${new Date(renews).toLocaleDateString()}` : ' · no expiry'}</span>}
              {signedIn
                ? <button className={`cta${mine ? ' alt' : ''}`} disabled={busy !== null} aria-busy={busy === p.id} onClick={() => void subscribe(p)}>{busy === p.id ? <><i className="spin" aria-hidden="true" />Connecting…</> : mine ? 'Renew or extend' : `Choose ${p.name}`}</button>
                : <Link className="cta" to="/">Sign in to subscribe</Link>}
            </article>
          );
        })}
      </div>
      <p className="note">Prices in {CURRENCY}. Payment is taken on Paystack's secure page; RYKE never sees or stores your card details. Each payment covers one period and does not renew automatically. Taxes may apply. Trading carries a high risk of loss; RYKE is a journal, not financial advice.</p>
    </>
  );
}

export function PricingPublic() {
  return <Shell wide title="Plans and pricing" intro={`Three plans. ${DISCOUNT_PCT}% launch discount on every plan, and ${YEARLY_DISCOUNT_PCT}% off again when you pay yearly.`}><Table /><p><Link to="/faq">Read the FAQ</Link> · <Link to="/support">Contact support</Link> · <Link to="/">Open the app</Link></p></Shell>;
}
export default function Plans() {
  return <><PageHead title="Plans" sub={`${DISCOUNT_PCT}% launch discount on every plan; ${YEARLY_DISCOUNT_PCT}% off again when paid yearly.`} /><Table signedIn /></>;
}
