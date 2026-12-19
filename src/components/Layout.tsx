import { ReactNode, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useIdleLogout } from '../auth/useIdleLogout';
import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';
import { Legal, Wordmark } from './Brand';
import { Alert } from './ui';
import { useBrokerSync } from '../lib/broker';

const ICONS: Record<string, string> = {
  dashboard: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  open: 'M12 5v14M5 12h14', close: 'M5 12l5 5 9-10',
  trades: 'M4 6h16M4 12h16M4 18h16', analytics: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  psychology: 'M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8',
  accounts: 'M3 7h18v12H3zM3 11h18M7 15h4', journal: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  reports: 'M7 3h8l4 4v14H7zM15 3v4h4M10 13h6M10 17h6', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" aria-hidden><path d={ICONS[name]} /></svg>;
const NAV = [
  ['/', 'dashboard', 'Dashboard'], ['/open', 'open', 'Open trade'], ['/close', 'close', 'Close trade'], ['/trades', 'trades', 'Trade ledger'],
  ['/analytics', 'analytics', 'Analytics'], ['/win-rate', 'analytics', 'Win rate calculator'], ['/psychology', 'psychology', 'Psychology'], ['/accounts', 'accounts', 'Accounts & risk'],
  ['/journal', 'journal', 'Journal'], ['/reports', 'reports', 'Reports'], ['/plans', 'accounts', 'Plans'], ['/settings', 'settings', 'Settings'],
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { logout, flash, clearFlash } = useAuth();
  const { data, reload } = useStore();
  useBrokerSync();
  const [more, setMore] = useState(false);
  const { pathname } = useLocation();
  useIdleLogout(data.prefs.idle_timeout_minutes, logout);
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [pathname]);
  const toggleTheme = async () => {
    await run(supabase.from('user_preferences').update({ theme: data.prefs.theme === 'dark' ? 'light' : 'dark' }).eq('user_id', data.prefs.user_id));
    await reload();
  };
  const link = ([to, icon, label]: (typeof NAV)[number]) => <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} /><span>{label}</span></NavLink>;
  const foot = (
    <>
      <button className="ghost" onClick={() => void toggleTheme()}>{data.prefs.theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
      <button className="ghost" onClick={() => void logout()}>Log out</button>
    </>
  );
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="side">
        <Wordmark />
        <nav aria-label="Main">{NAV.map(link)}</nav>
        <div className="side-foot"><span className="who">{data.profile.display_name || 'Trader'}</span>{foot}<Legal /></div>
      </aside>
      <header className="topbar"><Wordmark /></header>
      <main id="main" key={pathname}>{flash && <div onClick={clearFlash}><Alert kind={flash.kind}>{flash.text} <button className="link" onClick={clearFlash}>Dismiss</button></Alert></div>}{children}</main>
      <nav className="tabbar" aria-label="Main (mobile)">
        {[NAV[0], NAV[1], NAV[2], NAV[3]].map(link)}
        <button aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /><span>More</span></button>
      </nav>
      {more && (
        <div className="sheet-back" onClick={() => setMore(false)}>
          <nav className="sheet" aria-label="More pages" onClick={(e) => e.stopPropagation()}>{NAV.slice(4).map(link)}<div>{foot}</div><Legal /></nav>
        </div>
      )}
    </div>
  );
}
