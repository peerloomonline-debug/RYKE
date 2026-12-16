import { useEffect } from 'react';
import { brand } from '../config/brand';
import { Emblem } from './Brand';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const INTRO_MS = 2200, OUTRO_MS = 2000;

function useFinish(ms: number, done: () => void) {
  useEffect(() => {
    const t = setTimeout(done, reduced() ? 600 : ms);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Opening: the emblem fades in, a hairline fills beneath it, then the name and slogan settle. Quiet by design. */
export function Splash({ done }: { done: () => void }) {
  useFinish(INTRO_MS, done);
  return (
    <div className="cine intro" role="presentation">
      <div className="stage">
        <div className="mark"><Emblem size={84} /></div>
        <h1>{brand.name}</h1>
        <p className="slogan">{brand.slogan}</p>
        <span className="rule" style={{ animationDuration: `${INTRO_MS}ms` }} />
      </div>
      <button className="skip" onClick={done}>Skip</button>
    </div>
  );
}

/** Exit: shown only while the session is revoked. */
export function Farewell({ done }: { done: () => void }) {
  useFinish(OUTRO_MS, done);
  return (
    <div className="cine outro" role="status" aria-live="polite">
      <div className="stage">
        <div className="mark"><Emblem size={64} /></div>
        <p className="ending">You have been signed out.</p>
        <p className="slogan">{brand.name} · {brand.category}</p>
        <span className="rule" style={{ animationDuration: `${OUTRO_MS}ms` }} />
      </div>
    </div>
  );
}
