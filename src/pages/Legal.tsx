import { ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { brand } from '../config/brand';
import { Emblem, Legal } from '../components/Brand';

/** Public pages: reachable signed out (from the sign-in screen) and signed in. Plain content, no data access. */
export function Shell({ title, intro, children, wide = false }: { title: string; intro: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => { document.title = `${title} · ${brand.name}`; window.scrollTo(0, 0); return () => { document.title = `${brand.name} — ${brand.category}`; }; }, [title]);
  return (
    <div className="pub">
      <header><Link to="/" className="wordmark" aria-label={`${brand.name} home`}><Emblem size={28} /><span><b>{brand.name}</b><small>{brand.category}</small></span></Link><Link to="/" className="ghost-link">Open the app</Link></header>
      <main id="main" className={wide ? 'wide' : undefined}>
        <h1>{title}</h1>
        <p className="lede">{intro}</p>
        {children}
        <p className="note">Last updated {brand.legalUpdated}. Questions: <a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a></p>
      </main>
      <footer><Legal /></footer>
    </div>
  );
}
const Sec = ({ h, children }: { h: string; children: ReactNode }) => <section><h2>{h}</h2>{children}</section>;

export function About() {
  return (
    <Shell title="About RYKE" intro={`${brand.fullName} is a private trading journal, analytics and discipline tool. ${brand.slogan}`}>
      <Sec h="What it does">
        <ul>
          <li>Records every trade with its plan, risk, partial closes, charges and your reasoning, including limit and stop orders that have not filled yet.</li>
          <li>Measures results with decimal-safe arithmetic: win rate, expectancy, drawdown, risk per trade, and your results by strategy, instrument and time.</li>
          <li>Tracks account rules (daily loss, maximum drawdown, trades per day) so breaches are visible before they cost you.</li>
          <li>Imports closed trades from a MetaTrader 5 history report, and produces PDF and CSV reports.</li>
        </ul>
      </Sec>
      <Sec h="How your data is treated">
        <ul>
          <li>Your journal is yours. Each record is locked to your account at the database level, so another user cannot read it.</li>
          <li>RYKE does not sell your data, show advertising, or run third-party analytics or tracking cookies.</li>
          <li>RYKE never asks for, and never stores, your broker trading password. Do not enter one.</li>
          <li>You can export everything or delete your account and all its data from Settings at any time.</li>
        </ul>
      </Sec>
      <Sec h="What it is not">
        <p>RYKE is not a broker, does not place or manage trades, and does not give investment, legal or tax advice. Figures are calculated from what you record and can differ from your broker's or prop firm's official statements. Read the <Link to="/risk">risk notice</Link>.</p>
      </Sec>
      <Sec h="Who is behind it">
        <p>{brand.ownership}. {brand.copyright} Built with open-source components; their licences are listed in the project repository.</p>
      </Sec>
    </Shell>
  );
}

export function Privacy() {
  return (
    <Shell title="Privacy notice" intro="What RYKE collects, why, who helps run it, and the choices you have. This is a plain-language summary of how the service is built to work.">
      <Sec h="What we collect">
        <ul>
          <li><b>Account:</b> your email address, display name, and sign-in security data (such as a hashed password and two-step verification settings).</li>
          <li><b>Journal content you enter:</b> accounts, trades, prices, sizes, notes, tags, goals, journal entries and preferences.</li>
          <li><b>Imported files:</b> positions from a MetaTrader history report you choose to upload. The file itself is read in your browser and is not kept; only the trades you confirm are saved.</li>
          <li><b>Technical records:</b> sign-in times and an audit trail of changes to your records, used for security and to help you review your own history.</li>
        </ul>
      </Sec>
      <Sec h="Why we use it">
        <p>Only to provide the journal, keep your account secure, send the account emails you trigger (verification, password reset), and fix faults. We do not sell it and do not use it for advertising.</p>
      </Sec>
      <Sec h="Who processes it for us">
        <ul>
          <li><b>Supabase</b> hosts the database, sign-in and account emails.</li>
          <li><b>Vercel</b> hosts the website.</li>
          <li><b>MetaApi</b> is involved only if you use the optional live broker connection, where the read-only investor password is passed to it to read your account. Do not use this feature if you are not comfortable with that.</li>
        </ul>
        <p>These providers may process data in countries other than your own.</p>
      </Sec>
      <Sec h="Storage in your browser">
        <p>RYKE keeps your sign-in session and theme choice in your browser's local storage. These are needed for the app to work; there are no advertising or analytics cookies.</p>
      </Sec>
      <Sec h="How long we keep it">
        <p>For as long as your account exists. When you delete your account in Settings, your profile and journal data are removed. Backups held by our providers can persist for a limited period before they are overwritten.</p>
      </Sec>
      <Sec h="Your choices and rights">
        <p>You can view and edit your records in the app, export them as JSON, and delete your account. You may also ask us to access, correct or erase your personal data, or object to its use, under the data-protection law that applies to you (including Ghana's Data Protection Act, 2012 and, where it applies, the GDPR). Write to <a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a>.</p>
      </Sec>
      <Sec h="Security">
        <p>Records are isolated per user with database row-level security, connections use HTTPS, sessions end after the idle time you choose, and optional two-step verification is available. No system is perfectly secure; use a unique password and turn on two-step verification.</p>
      </Sec>
      <Sec h="Children">
        <p>RYKE is for adults. It is not directed at anyone under 18.</p>
      </Sec>
    </Shell>
  );
}

export function Terms() {
  return (
    <Shell title="Terms of use" intro="By creating an account or using RYKE you agree to these terms. If you do not agree, do not use the service.">
      <Sec h="The service">
        <p>RYKE is a journal and analytics tool provided as is and as available. Features may change, and the service may be interrupted for maintenance or for reasons outside our control.</p>
      </Sec>
      <Sec h="No advice">
        <p>Nothing in RYKE is investment, financial, legal or tax advice, a recommendation, or an offer to buy or sell anything. You alone are responsible for your trading decisions. See the <Link to="/risk">risk notice</Link>.</p>
      </Sec>
      <Sec h="Your account and content">
        <ul>
          <li>You must be at least 18 and provide accurate information.</li>
          <li>Keep your password and verification device secure. You are responsible for activity on your account.</li>
          <li>You own the content you enter. You give us permission to store and process it only to run the service for you.</li>
          <li>You are responsible for the accuracy of what you record. Check important figures against your broker's statements.</li>
        </ul>
      </Sec>
      <Sec h="Acceptable use">
        <p>Do not attack, overload, probe or reverse-engineer the service, access another person's data, upload malware, break the law, or use the service to mislead others about trading results.</p>
      </Sec>
      <Sec h="Ownership">
        <p>The RYKE name, emblem, software and design are the property of PeerLoom Ryke. {brand.copyright}</p>
      </Sec>
      <Sec h="Liability">
        <p>To the fullest extent the law allows, the owner is not liable for trading losses, lost profits, or indirect or consequential loss arising from use of, or inability to use, the service, including errors in calculations or imports. Nothing here limits liability that cannot be limited by law.</p>
      </Sec>
      <Sec h="Ending use and changes">
        <p>You can stop at any time and delete your account in Settings. We may suspend accounts that break these terms. We may update these terms; continued use after a change means you accept it. Governing law is the law of the Republic of Ghana.</p>
      </Sec>
    </Shell>
  );
}

export function Risk() {
  return (
    <Shell title="Risk notice" intro="Trading leveraged products such as forex, metals, indices and crypto carries a high risk of loss.">
      <Sec h="Please understand">
        <ul>
          <li>You can lose some or all of the money you trade with, and on some products more than you deposit.</li>
          <li>Past results, including those shown in your own journal, do not predict future results.</li>
          <li>Statistics such as win rate and expectancy describe what you recorded. They are not a promise or a forecast.</li>
          <li>Calculations in RYKE are aids. Prop firm and broker rules, contract specifications, swaps and fees differ, and their official figures always prevail.</li>
          <li>Only trade money you can afford to lose, and seek independent advice if you are unsure.</li>
        </ul>
      </Sec>
    </Shell>
  );
}

const FAQS: [string, ReactNode][] = [
  ['What is RYKE?', <>A private trading journal, analytics and discipline tool. It records and measures what you did. It is not financial advice and it does not place trades.</>],
  ['Does RYKE need my broker password?', <>No. You can bring in past trades by exporting your MetaTrader 5 history report and importing the file (Accounts, then Import MT5 history). You never hand over a broker password. A live broker feed is not available at the moment.</>],
  ['How do I import my MT5 history?', <>In MetaTrader 5 open the History tab, right-click, choose Report and save it as HTML (or save a CSV). Then open Accounts in RYKE, pick the account and choose Import MT5 history. Importing the same file twice skips trades already saved. If a file does not import, email us and we will look at it.</>],
  ['What do the plans include, and when can I pay?', <>Starter, Pro and Elite are described on the <Link to="/pricing">plans page</Link>. You can pay securely through Paystack. Each payment covers one period (a month or a year) and does not renew by itself, so nothing is charged without your action.</>],
  ['How do the discounts work?', <>The prices shown already include a 20% launch discount. Paying yearly gives a further 5% off 12 months of the monthly price.</>],
  ['Is my data private?', <>Your records are tied to your account and protected so other users cannot read them. You can export your data as JSON and delete your account at any time in Settings. See the <Link to="/privacy">Privacy policy</Link> for details.</>],
  ['Are the win rate and other statistics a forecast?', <>No. They describe what you recorded. Past results do not predict future results. Read the <Link to="/risk">Risk notice</Link>.</>],
  ['I forgot my password or did not get my email.', <>Use Forgot password on the sign-in screen and check your spam folder. If it still does not arrive, contact support with the email address you registered with.</>],
];
export function Faq() {
  return (
    <Shell title="Frequently asked questions" intro="Quick answers. If yours is not here, we are happy to help.">
      <div className="faq">{FAQS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      <Sec h="Still need help?"><p>Email <a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a> or visit <Link to="/support">Support</Link>.</p></Sec>
    </Shell>
  );
}
export function Support() {
  const subject = (s: string) => `mailto:${brand.contactEmail}?subject=${encodeURIComponent(`RYKE support: ${s}`)}`;
  return (
    <Shell title="Support" intro="Real people read every message. Tell us what happened and what you expected.">
      <Sec h="Email us">
        <p><a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a></p>
        <ul>
          <li><a href={subject('Account or sign-in')}>Account or sign-in problem</a></li>
          <li><a href={subject('Import or data')}>Import or data problem</a></li>
          <li><a href={subject('Plans and billing')}>Plans and billing question</a></li>
          <li><a href={subject('Feedback')}>Feedback or an idea</a></li>
        </ul>
      </Sec>
      <Sec h="Helpful to include">
        <p>The page you were on and what you clicked, the exact message you saw, and your device and browser. Never send your password or broker login details.</p>
      </Sec>
      <Sec h="More"><p>See the <Link to="/faq">FAQ</Link> and <Link to="/pricing">plans</Link>.</p></Sec>
    </Shell>
  );
}
