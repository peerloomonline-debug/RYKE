import { useEffect } from 'react';
import { brand } from '../config/brand';
import { Emblem } from './Brand';
import { CandleScene } from './CandleScene';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const INTRO_MS = 3400, OUTRO_MS = 3600;

function useFinish(ms: number, done: () => void) {
  useEffect(() => {
    const t = setTimeout(done, reduced() ? 700 : ms);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Opening: dark frame → ambient light → candles rise → emblem turns into place → sheen → wordmark → slogan. */
export function Splash({ done }: { done: () => void }) {
  useFinish(INTRO_MS, done);
  const motion = !reduced();
  return (
    <div className="cine intro" role="presentation">
      <div className="ambient" />
      {motion && <CandleScene mode="intro" duration={INTRO_MS / 1000} />}
      <div className="flare" />
      <div className="stage">
        <div className="emblem-3d"><Emblem size={132} depth={7} /><span className="sheen-clip"><span className="sheen" /></span></div>
        <h1 aria-label={brand.name}>{[...brand.name].map((c, i) => <span key={i} style={{ animationDelay: `${1.55 + i * 0.11}s` }} aria-hidden>{c}</span>)}</h1>
        <p className="slogan">{brand.slogan}</p>
      </div>
      <button className="skip" onClick={done}>Skip</button>
    </div>
  );
}

/** Exit: protected screens are already gone; this plays only while the session is being revoked. */
export function Farewell({ done }: { done: () => void }) {
  useFinish(OUTRO_MS, done);
  const motion = !reduced();
  return (
    <div className="cine outro" role="status" aria-live="polite">
      <div className="ambient" />
      {motion && <CandleScene mode="outro" duration={OUTRO_MS / 1000} />}
      <div className="stage">
        <div className="emblem-3d"><Emblem size={116} depth={9} /><span className="sheen-clip"><span className="sheen" /></span></div>
        <p className="ending">Session closed. Your records are locked.</p>
        <p className="slogan">{brand.name} · {brand.category}</p>
      </div>
    </div>
  );
}
