import { useEffect } from 'react';
import { brand } from '../config/brand';
import { Emblem } from './Brand';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useFinish(ms: number, done: () => void) {
  useEffect(() => {
    const t = setTimeout(done, reduced() ? Math.min(ms, 600) : ms);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Opening sequence: dark frame → ambient light → emblem turns into place → sheen → wordmark → slogan. */
export function Splash({ done }: { done: () => void }) {
  useFinish(3100, done);
  return (
    <div className="cine intro" onClick={done} role="presentation">
      <div className="ambient" />
      <div className="stage">
        <div className="emblem-3d"><Emblem size={132} depth={7} /><span className="sheen" /></div>
        <h1 aria-label={brand.name}>{[...brand.name].map((c, i) => <span key={i} style={{ animationDelay: `${1.35 + i * 0.1}s` }} aria-hidden>{c}</span>)}</h1>
        <p className="slogan">{brand.slogan}</p>
      </div>
      <button className="skip" onClick={done}>Skip intro</button>
    </div>
  );
}

/** Exit sequence: the interface is already gone; this only plays while the session is being revoked. */
export function Farewell({ done }: { done: () => void }) {
  useFinish(2300, done);
  return (
    <div className="cine outro" role="status">
      <div className="ambient" />
      <div className="stage">
        <div className="rings"><i /><i /><i /></div>
        <div className="emblem-3d"><Emblem size={112} depth={9} /></div>
        <p className="ending">Session closed. Your records are locked.</p>
        <p className="slogan">{brand.name} · {brand.category}</p>
      </div>
    </div>
  );
}
