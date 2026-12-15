import { useEffect, useRef } from 'react';
import { brand } from '../config/brand';

/**
 * Original 3D candlestick vortex, drawn on a 2D canvas with a small perspective projection.
 * Every ring is a price chart bent around a circle; together they climb as a rising spiral.
 * 'intro': the rings ripple up around the emblem while the camera dollies in, then dissolve.
 * 'outro': the vortex spins faster and faster, collapses into a point with light trails, fires a
 * pillar of light, flashes and sends out shockwaves as the emblem appears. Pure decoration.
 */
type V = [number, number, number];
interface Candle { r: number; a: number; o: number; c: number; h: number; l: number; delay: number; ring: number; k: number }

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOutBack = (t: number) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const hex = (h: string): V => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as V;
const POS: V = (() => { const b = hex(brand.colors.positive); return [Math.min(255, b[0] + 10), Math.min(255, b[1] + 40), Math.min(255, b[2] + 24)]; })();
const NEG: V = (() => { const b = hex(brand.colors.negative); return [Math.min(255, b[0] + 30), b[1] + 8, Math.min(255, b[2] + 14)]; })();
const ACC = hex(brand.colors.accent);
const BG: V = [5, 5, 8];

function build(rings: number): Candle[] {
  const rnd = mulberry(2026), out: Candle[] = [];
  for (let ring = 0; ring < rings; ring++) {
    const r = 3.7 + ring * 1.75, n = Math.floor((Math.PI * 2 * r) / 0.7);
    let price = 0.9;
    for (let i = 0; i < n; i++) {
      const frac = i / n, a = frac * Math.PI * 2;
      // Trend climbs once around the ring; noise gives the candle personality.
      const o = price, drift = 0.035 + frac * 0.06, c = Math.max(0.35, o + drift + (rnd() - 0.46) * 0.7);
      const h = Math.max(o, c) + rnd() * 0.7, l = Math.max(0.1, Math.min(o, c) - rnd() * 0.6);
      const lift = 0.42 + ring * 0.09 + frac * 0.5;
      out.push({ r, a, o, c, h, l, ring, k: lift, delay: 0.12 + ring * 0.15 + frac * 0.5 });
      price = c;
    }
  }
  return out;
}

export function CandleScene({ mode, duration, onFrame }: { mode: 'intro' | 'outro'; duration: number; onFrame?: (t: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const small = canvas.clientWidth < 640;
    const candles = build(small ? 4 : 5);
    const rnd = mulberry(77);
    const embers = Array.from({ length: small ? 50 : 110 }, () => ({ a: rnd() * 6.283, r: 2 + rnd() * 13, y: rnd() * 7, s: 0.25 + rnd() * 0.9, z: 0.4 + rnd() * 1.2 }));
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
    const outro = mode === 'outro';
    const COLLAPSE_AT = 1.45, COLLAPSE_LEN = 1.05, BANG = COLLAPSE_AT + COLLAPSE_LEN;

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      onFrame?.(t);
      const cT = outro ? easeInOut(clamp((t - COLLAPSE_AT) / COLLAPSE_LEN)) : 0;
      // Motion-blur trails only while collapsing; otherwise a clean clear.
      if (outro && cT > 0.02 && t < BANG + 0.4) { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over'; }
      else ctx.clearRect(0, 0, w, h);

      const sceneAlpha = outro ? 1 - clamp((t - BANG - 0.15) / 0.5) : clamp(t / 0.5) * (1 - clamp((t - 2.45) / 0.85));
      if (sceneAlpha <= 0.004) { raf = requestAnimationFrame(frame); return; }

      // Camera: intro dollies in from high and wide; outro orbits, then pulls tight as the vortex collapses.
      const p = clamp(t / duration);
      const yaw = outro ? -0.5 + t * (0.5 + cT * 5.5) : -0.7 + t * 0.34;
      const pitch = outro ? 0.52 + cT * 0.1 : 0.66 - 0.2 * easeOut(p);
      const dist = outro ? 25 - cT * 6 : 31 - 8 * easeOut(p);
      const f = Math.min(w * 1.15, h * 1.55);
      const cx = w / 2, cy = h * 0.5 - 44;
      const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const proj = (x: number, y: number, z: number): V => {
        const x1 = x * cyw - z * syw, z1 = x * syw + z * cyw;
        const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp + dist;
        const k = f / Math.max(0.5, z2);
        return [cx + x1 * k, cy - y2 * k, z2];
      };
      ctx.globalAlpha = sceneAlpha;

      // ----- Floor: glowing disc, concentric rings and spokes -----
      const DR = f * 0.55;
      ctx.save(); ctx.translate(cx, cy + 6); ctx.scale(1, 0.42);
      const disc = ctx.createRadialGradient(0, 0, 0, 0, 0, DR);
      disc.addColorStop(0, `rgba(${ACC[0]},${ACC[1]},${ACC[2]},0.26)`); disc.addColorStop(1, 'rgba(91,71,214,0)');
      ctx.fillStyle = disc; ctx.fillRect(-DR, -DR, DR * 2, DR * 2); ctx.restore();
      ctx.lineWidth = 1;
      const pulse = (t * 2.6) % 15;
      for (let r = 2; r <= 15; r += 1.75) {
        const near = Math.max(0, 1 - Math.abs(r - pulse) / 1.6);
        ctx.strokeStyle = `rgba(${ACC[0]},${ACC[1]},${ACC[2]},${(0.05 + (1 - r / 17) * 0.09 + near * 0.35).toFixed(3)})`;
        ctx.beginPath();
        for (let s = 0; s <= 72; s++) { const a = (s / 72) * Math.PI * 2, q = proj(Math.cos(a) * r, 0, Math.sin(a) * r); if (s) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${ACC[0]},${ACC[1]},${ACC[2]},0.06)`;
      for (let s = 0; s < 24; s++) { const a = (s / 24) * Math.PI * 2, q0 = proj(Math.cos(a) * 2, 0, Math.sin(a) * 2), q1 = proj(Math.cos(a) * 15, 0, Math.sin(a) * 15); ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke(); }

      // ----- Candles -----
      interface Item { depth: number; draw: (reflect: boolean) => void }
      const items: Item[] = [];
      const spin = outro ? t * 0.35 + cT * cT * 9 : t * 0.12;
      for (const cd of candles) {
        const g = easeOutBack(clamp((t - cd.delay) / 0.7));
        if (g <= 0.001) continue;
        const rad = cd.r * Math.pow(1 - cT, 1.25);
        const ang = cd.a + spin * (1 + cd.ring * 0.18) + cT * (3 + cd.ring);
        const bx = Math.cos(ang) * rad, bz = Math.sin(ang) * rad;
        const sc = g * cd.k * (1 - cT * 0.9), lift = Math.sin(cT * Math.PI) * 2.4;
        const up = cd.c >= cd.o, base = up ? POS : NEG;
        const o = cd.o * sc + lift, c = cd.c * sc + lift, hi = cd.h * sc + lift, lo = cd.l * sc + lift;
        const y0 = Math.min(o, c), y1 = Math.max(o, c) + 0.05, r = 0.27 * (1 - cT * 0.55);
        // Rotate the box with its ring position so faces stay tangent.
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const corner = (dx: number, dz: number, y: number): V => proj(bx + dx * ca - dz * sa, y, bz + dx * sa + dz * ca);
        const P: V[] = [corner(-r, -r, y0), corner(r, -r, y0), corner(r, r, y0), corner(-r, r, y0), corner(-r, -r, y1), corner(r, -r, y1), corner(r, r, y1), corner(-r, r, y1)];
        const w0 = proj(bx, lo, bz), w1 = proj(bx, hi, bz);
        const depth = (w0[2] + w1[2]) / 2;
        const fog = clamp((depth - (dist - 11)) / 24) * 0.6;
        const tone = (lit: number) => {
          const k = 0.32 + 0.68 * lit;
          const col = [0, 1, 2].map((i) => Math.round((base[i] * k * (1 - fog) + BG[i] * fog) + (lit > 0.9 ? 26 : 8)));
          return `rgb(${col[0]},${col[1]},${col[2]})`;
        };
        items.push({
          depth,
          draw: (reflect) => {
            const my = (pt: V): [number, number] => [pt[0], reflect ? 2 * cy - pt[1] + 0 : pt[1]];
            const wa = my(w0), wb = my(w1);
            ctx.strokeStyle = `rgba(${base[0]},${base[1]},${base[2]},${reflect ? 0.5 : 0.95})`; ctx.lineWidth = Math.max(0.6, 1.5 * f / (depth * 42));
            ctx.beginPath(); ctx.moveTo(wa[0], wa[1]); ctx.lineTo(wb[0], wb[1]); ctx.stroke();
            const faces: [number[], number][] = [[[0, 1, 5, 4], 0.5], [[1, 2, 6, 5], 0.3], [[2, 3, 7, 6], 0.72], [[3, 0, 4, 7], 0.46], [[4, 5, 6, 7], 1]];
            for (const [idx, lit] of faces) {
              const pts = idx.map((i) => my(P[i]));
              const cross = (pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]);
              if (!reflect && lit < 1 && cross > 0) continue;
              ctx.fillStyle = tone(lit);
              ctx.beginPath(); pts.forEach((q, i) => { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill();
              if (!reflect && lit === 1) {
                // Neon rim on the top face
                ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = `rgba(${base[0]},${base[1]},${base[2]},${(0.55 * (1 - fog)).toFixed(3)})`; ctx.lineWidth = 1;
                ctx.stroke(); ctx.globalCompositeOperation = 'source-over';
              }
            }
          },
        });
      }
      items.sort((a, b) => b.depth - a.depth);
      // Reflection first (floor is glossy), then the real candles on top.
      ctx.save(); ctx.globalAlpha = sceneAlpha * 0.16;
      for (const it of items) it.draw(true);
      ctx.restore();
      ctx.globalAlpha = sceneAlpha;
      for (const it of items) it.draw(false);

      // ----- Embers: additive sparks drifting up (sucked in during collapse) -----
      ctx.globalCompositeOperation = 'lighter';
      for (const e of embers) {
        const rise = (e.y + t * e.s * 1.1) % 8;
        const rr = e.r * (1 - cT * 0.97), aa = e.a + t * 0.2 * e.z + cT * 5;
        const q = proj(Math.cos(aa) * rr, rise * (1 - cT * 0.6), Math.sin(aa) * rr);
        const sz = Math.max(0.6, (f / q[2]) * 0.035 * e.z);
        const al = (1 - rise / 8) * 0.7 * clamp(t / 0.8);
        ctx.fillStyle = `rgba(200,190,255,${al.toFixed(3)})`; ctx.beginPath(); ctx.arc(q[0], q[1], sz, 0, 6.283); ctx.fill();
      }

      if (outro) {
        // Rising pillar of light fed by the collapsing core.
        const pillar = clamp((t - (COLLAPSE_AT + 0.55)) / 0.5) * (1 - clamp((t - BANG - 0.25) / 0.35));
        if (pillar > 0) {
          const gw = Math.max(8, f * 0.035 * (1 + pillar));
          const gl = ctx.createLinearGradient(0, cy, 0, 0);
          gl.addColorStop(0, `rgba(235,230,255,${(0.85 * pillar).toFixed(3)})`); gl.addColorStop(0.5, `rgba(${ACC[0]},${ACC[1]},${ACC[2]},${(0.4 * pillar).toFixed(3)})`); gl.addColorStop(1, 'rgba(91,71,214,0)');
          ctx.globalAlpha = 1; ctx.fillStyle = gl; ctx.fillRect(cx - gw / 2, 0, gw, cy);
        }
        const glow = clamp((t - (COLLAPSE_AT + 0.2)) / 0.85) * (1 - clamp((t - BANG - 0.3) / 0.6));
        const R = Math.min(w, h) * (0.1 + glow * 0.36);
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
        gr.addColorStop(0, `rgba(255,255,255,${(glow * 0.75).toFixed(3)})`); gr.addColorStop(0.35, `rgba(${ACC[0]},${ACC[1]},${ACC[2]},${(glow * 0.5).toFixed(3)})`); gr.addColorStop(1, 'rgba(91,71,214,0)');
        ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        // Flash + two shockwave rings
        const flash = Math.max(0, 1 - Math.abs(t - BANG - 0.04) / 0.16);
        if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${(flash * 0.55).toFixed(3)})`; ctx.fillRect(0, 0, w, h); }
        for (const [d, width] of [[0, 3.5], [0.16, 2]] as const) {
          const ring = clamp((t - BANG - d) / 0.95);
          if (ring > 0 && ring < 1) {
            const e = easeOut(ring), rr = e * Math.max(w, h) * 0.62;
            ctx.strokeStyle = `rgba(205,196,255,${(0.7 * (1 - ring)).toFixed(3)})`; ctx.lineWidth = width * (1 - ring) + 0.5;
            ctx.beginPath(); ctx.ellipse(cx, cy + 14, rr, rr * 0.34, 0, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (t < duration + 0.2) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [mode, duration, onFrame]);
  return <canvas ref={ref} className="candle-canvas" aria-hidden />;
}
