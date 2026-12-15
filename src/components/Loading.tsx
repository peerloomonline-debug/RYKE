import { Emblem } from './Brand';
import { brand } from '../config/brand';

/** Full-screen branded loader: the emblem draws itself over a soft light. */
export function BrandLoader({ message, error, retry, extra }: { message?: string; error?: string | null; retry?: () => void; extra?: React.ReactNode }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="ambient soft" />
      <div className="loader-mark"><Emblem size={72} trace /></div>
      <b className="loader-name">{brand.name}</b>
      <p>{error ?? message ?? 'Preparing your terminal'}</p>
      {!error && <i className="loader-bar"><i /></i>}
      {error && <button className="primary" onClick={retry}>Try again</button>}
      {extra}
    </div>
  );
}

const Sk = ({ w, h = 14, r = 6, style }: { w?: string | number; h?: number; r?: number; style?: React.CSSProperties }) => <i className="skel" style={{ width: w ?? '100%', height: h, borderRadius: r, ...style }} />;

/** Page-shaped placeholder used while a screen's code or data loads. */
export function PageSkeleton() {
  return (
    <div className="skeleton-page" aria-busy="true" aria-label="Loading">
      <Sk w={220} h={28} /><Sk w={320} h={12} style={{ margin: '10px 0 22px' }} />
      <div className="stats">{Array.from({ length: 8 }, (_, i) => <div className="stat" key={i}><Sk w="55%" h={10} /><Sk w="80%" h={22} style={{ margin: '10px 0 6px' }} /><Sk w="40%" h={10} /></div>)}</div>
      <div className="cols wide-left"><div className="card"><Sk w="30%" h={12} style={{ marginBottom: 16 }} /><Sk h={230} r={10} /></div><div className="card"><Sk w="40%" h={12} style={{ marginBottom: 16 }} /><Sk h={230} r={10} /></div></div>
    </div>
  );
}

/** Whole-app placeholder (shell + page) shown while the first data load runs after sign-in. */
export function AppSkeleton({ error, retry, extra }: { error?: string | null; retry?: () => void; extra?: React.ReactNode }) {
  if (error) return <BrandLoader error={error} retry={retry} extra={extra} />;
  return (
    <div className="shell" aria-busy="true">
      <aside className="side">
        <span className="wordmark"><Emblem size={28} trace /><span><b>{brand.name}</b><small>{brand.category}</small></span></span>
        <nav>{Array.from({ length: 9 }, (_, i) => <Sk key={i} h={34} r={8} style={{ margin: '3px 0', opacity: 1 - i * 0.07 }} />)}</nav>
      </aside>
      <header className="topbar"><span className="wordmark"><Emblem size={28} trace /><b>{brand.name}</b></span></header>
      <main><PageSkeleton /></main>
    </div>
  );
}
