import { useEffect, useRef } from 'react';
import { brand } from '../config/brand';

/**
 * Original 3D candlestick scene drawn on a 2D canvas with a small perspective projection.
 * 'intro': candles rise behind the emblem, then fade. 'outro': they rise, spiral into the centre and
 * detonate into a shockwave as the emblem appears. Pure decoration; it never touches user data.
 */
type V = [number, number, number];
interface Candle { x: number; z: number; o: number; c: number; h: number; l: number; delay: number; row: number }

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOutBack = (t: number) => { const c = 1.45; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hex = (h: string): V => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as V;
const POS = hex(brand.colors.positive), NEG = hex(brand.colors.negative), ACC = hex(brand.colors.accent);

function build(): Candle[] {
  const rnd = mulberry(2026), out: Candle[] = [];
  const rows = [-5, 0, 5], n = 31;
  rows.forEach((z, row) => {
    let price = 2 + row * 0.4;
    for (let i = 0; i < n; i++) {
      const drift = 0.07 + (i > 22 ? -0.18 : 0), o = price;
      const c = Math.max(0.6, o + drift + (rnd() - 0.5) * 1.5);
      const h = Math.max(o, c) + rnd() * 0.9, l = Math.max(0.15, Math.min(o, c) - rnd() * 0.9);
      out.push({ x: (i - (n - 1) / 2) * 1.05, z, o, c, h, l, delay: 0.1 + (i / n) * 0.85 + row * 0.12, row });
      price = c;
    }
  });
  return out;
}

export function CandleScene({ mode, duration, onFrame }: { mode: 'intro' | 'outro'; duration: number; onFrame?: (t: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const candles = build();
    let w = 0, h = 0, raf = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    const start = performance.now();

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      onFrame?.(t);
      ctx.clearRect(0, 0, w, h);
      const outro = mode === 'outro';
      const collapseT = outro ? easeInOut(clamp((t - 1.55) / 1.0)) : 0;
      const sceneAlpha = outro ? 1 - clamp((t - 2.35) / 0.45) : clamp(t / 0.6) * (1 - clamp((t - 1.9) / 0.9)) * 0.55;
      if (sceneAlpha <= 0.004) { raf = requestAnimationFrame(frame); return; }
      const yaw = -0.85 + t * (outro ? 0.42 + collapseT * 2.6 : 0.2);
      const pitch = 0.46 + (outro ? collapseT * 0.1 : 0);
      const dist = (outro ? 21 - collapseT * 4 : 24), f = Math.min(w * 1.05, h * 1.5);
      const cx = w / 2, cy = outro ? h * (0.68 + (0.5 - 0.68) * collapseT) - 44 * collapseT : h * 0.6;
      const cy_ = Math.cos(yaw), sy_ = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const proj = (p: V): V => {
        const x1 = p[0] * cy_ - p[2] * sy_, z1 = p[0] * sy_ + p[2] * cy_;
        const y2 = p[1] * cp - z1 * sp, z2 = p[1] * sp + z1 * cp + dist;
        const k = f / Math.max(0.5, z2);
        return [cx + x1 * k, cy - y2 * k, z2];
      };
      ctx.globalAlpha = sceneAlpha;

      // Floor grid, fading with distance.
      ctx.lineWidth = 1;
      for (let g = -16; g <= 16; g += 2) {
        for (const [a, b] of [[[g, 0, -14], [g, 0, 14]], [[-16, 0, g * 0.9], [16, 0, g * 0.9]]] as [V, V][]) {
          const p = proj(a), q = proj(b);
          const fade = clamp(1 - (Math.abs(g) / 18)) * 0.5;
          ctx.strokeStyle = `rgba(139,124,246,${(fade * 0.22).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
        }
      }

      type Face = { pts: V[]; depth: number; col: string };
      const faces: Face[] = [], wicks: { a: V; b: V; col: string; depth: number; width: number }[] = [];
      for (const cd of candles) {
        const g = easeOutBack(clamp((t - cd.delay) / 0.6));
        if (g <= 0) continue;
        // Collapse: spiral in towards the centre while shrinking.
        const swirl = collapseT * (3.2 + cd.row);
        const rad = 1 - collapseT, ang = swirl;
        const bx = (cd.x * Math.cos(ang) - cd.z * Math.sin(ang)) * rad, bz = (cd.x * Math.sin(ang) + cd.z * Math.cos(ang)) * rad;
        const sc = g * 1.35 * (1 - collapseT * 0.9), up = cd.c >= cd.o;
        const base = up ? POS : NEG;
        const o = cd.o * sc, c = cd.c * sc, hi = cd.h * sc, lo = cd.l * sc;
        const y0 = Math.min(o, c), y1 = Math.max(o, c) + 0.04, r = 0.34 * (1 - collapseT * 0.5);
        const v: V[] = [
          [bx - r, y0, bz - r], [bx + r, y0, bz - r], [bx + r, y0, bz + r], [bx - r, y0, bz + r],
          [bx - r, y1, bz - r], [bx + r, y1, bz - r], [bx + r, y1, bz + r], [bx - r, y1, bz + r],
        ];
        const P = v.map(proj);
        const shade = (n: number) => { const k = 0.45 + 0.55 * n; return `rgb(${Math.round(base[0] * k + 14)},${Math.round(base[1] * k + 14)},${Math.round(base[2] * k + 16)})`; };
        // Side faces plus top; shading from a fixed light direction.
        const sides: [number[], number][] = [[[0, 1, 5, 4], 0.55], [[1, 2, 6, 5], 0.35], [[2, 3, 7, 6], 0.7], [[3, 0, 4, 7], 0.5], [[4, 5, 6, 7], 1]];
        for (const [idx, lit] of sides) {
          const pts = idx.map((i) => P[i]);
          const cross = (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]);
          if (cross > 0 && idx !== sides[4][0]) continue;
          faces.push({ pts, depth: (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4, col: shade(lit) });
        }
        wicks.push({ a: proj([bx, lo, bz]), b: proj([bx, hi, bz]), col: `rgba(${base[0]},${base[1]},${base[2]},0.9)`, depth: P[0][2], width: Math.max(0.6, 1.6 * f / (P[0][2] * 40)) });
      }
      // Reflection on the floor (mirrored, very faint) painted first so the glass-floor feel reads.
      ctx.save();
      ctx.globalAlpha = sceneAlpha * 0.12;
      for (const fc of faces.sort((p, q) => q.depth - p.depth)) {
        ctx.fillStyle = fc.col; ctx.beginPath();
        fc.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], 2 * cy - p[1]) : ctx.moveTo(p[0], 2 * cy - p[1])));
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = sceneAlpha;
      for (const wk of wicks.sort((p, q) => q.depth - p.depth)) {
        ctx.strokeStyle = wk.col; ctx.lineWidth = wk.width; ctx.beginPath(); ctx.moveTo(wk.a[0], wk.a[1]); ctx.lineTo(wk.b[0], wk.b[1]); ctx.stroke();
      }
      for (const fc of faces) {
        ctx.fillStyle = fc.col; ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 0.6;
        ctx.beginPath(); fc.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill(); ctx.stroke();
      }

      if (outro) {
        // Core glow building as everything converges, then a shockwave ring.
        const glow = clamp((t - 1.7) / 0.9);
        ctx.globalCompositeOperation = 'lighter';
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * (0.12 + glow * 0.32));
        gr.addColorStop(0, `rgba(${ACC[0]},${ACC[1]},${ACC[2]},${(glow * 0.55 * (1 - clamp((t - 2.5) / 0.7))).toFixed(3)})`);
        gr.addColorStop(1, 'rgba(91,71,214,0)');
        ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        const ring = clamp((t - 2.45) / 0.9);
        if (ring > 0 && ring < 1) {
          ctx.strokeStyle = `rgba(190,180,255,${(0.5 * (1 - ring)).toFixed(3)})`; ctx.lineWidth = 2 + (1 - ring) * 3;
          ctx.beginPath(); ctx.ellipse(cx, cy, ring * Math.min(w, h) * 0.55, ring * Math.min(w, h) * 0.55 * 0.32, 0, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = 1;
      if (t < duration + 0.2) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [mode, duration, onFrame]);
  return <canvas ref={ref} className="candle-canvas" aria-hidden />;
}
