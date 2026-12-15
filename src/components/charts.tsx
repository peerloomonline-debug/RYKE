/** Original SVG charts. Values are converted to numbers here only, for drawing. */
import { KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { Empty } from './ui';
import { compact, niceTicks } from '../lib/ticks';
import type { Datum } from '../lib/finance/series';
export type { Datum };


function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const M = { l: 52, r: 12, t: 12, b: 26 };

function useHover(n: number, width: number, pick: (x: number, inner: number) => number) {
  const [i, setI] = useState<number | null>(null);
  return {
    i,
    handlers: {
      tabIndex: 0,
      onPointerMove: (e: PointerEvent<SVGSVGElement>) => {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left - M.l;
        setI(Math.max(0, Math.min(n - 1, pick(x, width - M.l - M.r))));
      },
      onPointerLeave: () => setI(null),
      onBlur: () => setI(null),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setI((p) => Math.max(0, Math.min(n - 1, (p ?? (e.key === 'ArrowLeft' ? n : -1)) + (e.key === 'ArrowLeft' ? -1 : 1))));
      },
    },
  };
}

function Grid({ ticks, y, width }: { ticks: number[]; y: (v: number) => number; width: number }) {
  return (
    <g>{ticks.map((t) => (
      <g key={t}>
        <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis-zero' : 'grid'} />
        <text x={M.l - 8} y={y(t) + 3} textAnchor="end">{compact(t)}</text>
      </g>
    ))}</g>
  );
}

export function LineChart({ data, label, height = 240, negative = false }: { data: Datum[]; label: string; height?: number; negative?: boolean }) {
  const [ref, w] = useWidth();
  const n = data.length;
  const { i, handlers } = useHover(n, w, (x, inner) => Math.round((x / inner) * (n - 1)));
  if (!n) return <Empty title="No closed results in this range" />;
  const values = data.map((d) => d.value);
  const ticks = niceTicks(Math.min(...values, ...(negative ? [0] : [])), Math.max(...values, ...(negative ? [0] : [])));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (k: number) => M.l + (n === 1 ? 0.5 : k / (n - 1)) * (w - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (height - M.t - M.b);
  const line = data.map((d, k) => `${k ? 'L' : 'M'}${x(k)},${y(d.value)}`).join('');
  return (
    <div ref={ref} className="chart">
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`${label}. ${n} points, latest ${data[n - 1].display}.`} {...handlers}>
          <Grid ticks={ticks} y={y} width={w} />
          <path d={`${line}L${x(n - 1)},${y(negative ? 0 : lo)}L${x(0)},${y(negative ? 0 : lo)}Z`} className={negative ? 'area neg' : 'area'} />
          <path d={line} className={negative ? 'line neg' : 'line'} />
          {n === 1 && <circle cx={x(0)} cy={y(data[0].value)} r="4" className="dot" />}
          <text x={M.l} y={height - 6}>{data[0].label}</text>
          {n > 1 && <text x={w - M.r} y={height - 6} textAnchor="end">{data[n - 1].label}</text>}
          {i !== null && <><line x1={x(i)} x2={x(i)} y1={M.t} y2={height - M.b} className="cursor" /><circle cx={x(i)} cy={y(data[i].value)} r="4" className="dot" /></>}
        </svg>
      )}
      {i !== null && <div className="tip" style={{ left: Math.min(Math.max(x(i), 70), w - 70) }}><small>{data[i].label}</small><b>{data[i].display}</b></div>}
    </div>
  );
}

export function BarChart({ data, label, height = 220, neutral = false }: { data: Datum[]; label: string; height?: number; neutral?: boolean }) {
  const [ref, w] = useWidth();
  const n = data.length;
  const { i, handlers } = useHover(n, w, (x, inner) => Math.floor((x / inner) * n));
  if (!n || data.every((d) => d.value === 0 && neutral)) return <Empty title="Nothing to plot for this range" />;
  const ticks = niceTicks(Math.min(0, ...data.map((d) => d.value)), Math.max(0, ...data.map((d) => d.value)));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const slot = (w - M.l - M.r) / n, bw = Math.max(1, Math.min(34, slot * 0.66));
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (height - M.t - M.b);
  // Label only as many columns as fit without collisions.
  const every = Math.max(1, Math.ceil((n * 66) / Math.max(1, w - M.l - M.r)));
  return (
    <div ref={ref} className="chart">
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`${label}. ${data.slice(-12).map((d) => `${d.label}: ${d.display}`).join(', ')}`} {...handlers}>
          <Grid ticks={ticks} y={y} width={w} />
          {data.map((d, k) => (
            <g key={d.label}>
              <rect x={M.l + k * slot + (slot - bw) / 2} y={Math.min(y(d.value), y(0))} width={bw} height={Math.max(d.value ? 1 : 0, Math.abs(y(d.value) - y(0)))}
                className={`bar ${neutral ? '' : d.value >= 0 ? 'pos' : 'neg'} ${i === k ? 'on' : ''}`} rx="1.5" />
              {k % every === 0 && <text x={M.l + k * slot + slot / 2} y={height - 6} textAnchor="middle">{d.label}</text>}
            </g>
          ))}
        </svg>
      )}
      {i !== null && <div className="tip" style={{ left: Math.min(Math.max(M.l + i * slot + slot / 2, 70), w - 70) }}><small>{data[i].label}</small><b>{data[i].display}</b></div>}
    </div>
  );
}

/** Horizontal breakdown: labels never collide, at any screen width. */
export function Breakdown({ data }: { data: (Datum & { note?: string })[] }) {
  if (!data.length) return <Empty title="No closed trades to compare" />;
  const max = Math.max(...data.map((d) => Math.abs(d.value)), 1e-9);
  return (
    <ul className="breakdown">
      {data.map((d) => (
        <li key={d.label}>
          <span>{d.label}{d.note && <small>{d.note}</small>}</span>
          <b className={d.value > 0 ? 'pos' : d.value < 0 ? 'neg' : ''}>{d.display}</b>
          <i><i className={d.value >= 0 ? 'pos' : 'neg'} style={{ width: `${(Math.abs(d.value) / max) * 100}%` }} /></i>
        </li>
      ))}
    </ul>
  );
}

export function Donut({ wins, losses, breakeven, centre }: { wins: number; losses: number; breakeven: number; centre: string }) {
  const total = wins + losses + breakeven;
  if (!total) return <Empty title="No closed trades yet" />;
  const parts = [['Wins', wins, 'pos'], ['Losses', losses, 'neg'], ['Break-even', breakeven, 'flat']] as const;
  let offset = 25;
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={`${wins} wins, ${losses} losses, ${breakeven} break-even`}>
        {parts.map(([name, v, c]) => {
          const len = (v / total) * 100;
          const el = <circle key={name} cx="21" cy="21" r="15.9155" className={c} strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={offset} />;
          offset -= len;
          return el;
        })}
        <text x="21" y="22.5" textAnchor="middle">{centre}</text>
      </svg>
      <ul>{parts.map(([name, v, c]) => <li key={name}><i className={c} />{name}<b>{v}</b></li>)}</ul>
    </div>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  const d = values.map((v, k) => `${k ? 'L' : 'M'}${(k / (values.length - 1)) * 100},${22 - ((v - min) / span) * 20}`).join('');
  return <svg className="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden><path d={d} className={values[values.length - 1] >= values[0] ? 'pos' : 'neg'} /></svg>;
}
