import { Link } from 'react-router-dom';
import { brand } from '../config/brand';

const path = (pts: readonly (readonly [number, number])[], close = false) => `M${pts.map((p) => p.join(' ')).join('L')}${close ? 'Z' : ''}`;

/** Original hexagonal emblem. `depth` stacks offset copies for a dimensional, extruded look. */
export function Emblem({ size = 32, depth = 0, className = '', trace = false }: { size?: number; depth?: number; className?: string; trace?: boolean }) {
  const { frame, glyph } = brand.emblem;
  const shape = (
    <>
      <path d={path(frame, true)} strokeWidth="4" pathLength="1" />
      {glyph.map((g, i) => <path key={i} d={path(g)} strokeWidth="6.5" pathLength="1" />)}
    </>
  );
  return (
    <svg className={`emblem ${trace ? 'trace' : ''} ${className}`} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${brand.name} emblem`} fill="none" strokeLinejoin="bevel">
      <defs>
        <linearGradient id="ryke-metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e9e7ff" /><stop offset=".45" stopColor={brand.colors.accent} /><stop offset="1" stopColor="#3b2f8f" />
        </linearGradient>
      </defs>
      {Array.from({ length: depth }, (_, i) => (
        <g key={i} stroke="#241d57" opacity={0.85 - (i / depth) * 0.5} transform={`translate(${(depth - i) * 0.5} ${(depth - i) * 0.7})`}>{shape}</g>
      ))}
      <g stroke="url(#ryke-metal)">{shape}</g>
    </svg>
  );
}
export function Wordmark() {
  return (
    <span className="wordmark"><Emblem size={28} /><span><b>{brand.name}</b><small>{brand.category}</small></span></span>
  );
}
export function Legal() {
  return (
    <div className="legal">
      <p>{brand.ownership}<br />{brand.copyright}</p>
      <div className="legal-links"><Link to="/pricing">Plans</Link><Link to="/faq">FAQ</Link><Link to="/support">Support</Link><Link to="/about">About</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/risk">Risk</Link></div>
    </div>
  );
}
