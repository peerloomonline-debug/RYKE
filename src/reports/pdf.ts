/** RYKE report generator. Everything is drawn as vectors from the user's own records. */
import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import { brand } from '../config/brand';
import { CLOSE_METHODS, CLOSE_REASONS, Dataset, SESSIONS } from '../data/types';
import { D, Dec, fmtMoney, fmtNum, fmtPct, fmtPlain, sum } from '../lib/finance/money';
import { Analysis, EquityPoint, analyse, buildTrades } from '../lib/finance/metrics';
import * as S from '../lib/finance/series';
import { DateRange, fmtDateTime, fmtDay, fmtDuration, inRange, periodKey } from '../lib/time';
import { compact, niceTicks } from '../lib/ticks';
import { INTER_BOLD, INTER_REGULAR, INTER_SEMIBOLD } from './fonts';

const W = 210, H = 297, X = 15, CW = W - 2 * X, TOP = 28, BOTTOM = 271;
type RGB = [number, number, number];
const INK: RGB = [22, 22, 31], MUTED: RGB = [112, 112, 128], LINE: RGB = [226, 226, 235], PANEL: RGB = [246, 246, 250], PANEL2: RGB = [236, 236, 244];
const NIGHT: RGB = [10, 10, 16], WHITE: RGB = [255, 255, 255], SILVER: RGB = [176, 176, 194], WARN: RGB = [196, 138, 38];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const ACCENT = rgb(brand.colors.accentStrong), ACCENT_L = rgb(brand.colors.accent), POS = rgb(brand.colors.positive), NEG = rgb(brand.colors.negative);
const signColor = (v: number | D | null | undefined): RGB => { const n = v === null || v === undefined ? 0 : Number(v); return n > 0 ? POS : n < 0 ? NEG : INK; };

/** Inter's Latin subset lacks a few arrows and comparison signs; substitute those, replace anything else unknown. */
export const pdfText = (s: string) => Array.from(s.replace(/→/g, '->').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠/g, '!='))
  .map((ch) => { const c = ch.codePointAt(0)!; return c === 9 || c === 10 || c === 13 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || (c >= 0x2000 && c <= 0x206f) || c === 0x20ac || c === 0x2212 ? ch : '?'; }).join('');

type Weight = 'r' | 's' | 'b';
interface Rect { x: number; y: number; w: number; h: number }

class Report {
  doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  y = TOP;
  private cover = false;
  constructor(private title: string, private subtitle: string) {
    const d = this.doc;
    d.addFileToVFS('Inter-Regular.ttf', INTER_REGULAR); d.addFont('Inter-Regular.ttf', 'Inter', 'normal');
    d.addFileToVFS('Inter-Bold.ttf', INTER_BOLD); d.addFont('Inter-Bold.ttf', 'Inter', 'bold');
    d.addFileToVFS('Inter-SemiBold.ttf', INTER_SEMIBOLD); d.addFont('Inter-SemiBold.ttf', 'InterSemi', 'normal');
    d.setProperties({ title: `${brand.fullName} - ${title}`, author: brand.owner, creator: brand.fullName, subject: subtitle });
  }
  f(size: number, color: RGB = INK, w: Weight = 'r') {
    this.doc.setFont(w === 's' ? 'InterSemi' : 'Inter', w === 'b' ? 'bold' : 'normal').setFontSize(size).setTextColor(...color);
  }
  t(s: string, x: number, y: number, opts?: { align?: 'left' | 'right' | 'center'; charSpace?: number }) { this.doc.text(pdfText(s), x, y, opts); }
  width(s: string) { return this.doc.getTextWidth(pdfText(s)); }
  fit(s: string, max: number): string {
    if (this.width(s) <= max) return s;
    let out = s;
    while (out.length > 1 && this.width(`${out}…`) > max) out = out.slice(0, -1);
    return `${out.trimEnd()}…`;
  }
  alpha(a: number, fn: () => void) {
    const GS = (this.doc as unknown as { GState: new (o: { opacity: number }) => never }).GState;
    this.doc.saveGraphicsState(); this.doc.setGState(new GS({ opacity: a })); fn(); this.doc.restoreGraphicsState();
  }
  fill(c: RGB) { this.doc.setFillColor(...c); }
  /** Soft accent glow confined to a card so it never spills past the edges. */
  glow(r: Rect, cx: number, cy: number, rad: number) {
    this.doc.saveGraphicsState(); this.doc.rect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, null); this.doc.clip(); this.doc.discardPath();
    for (let i = 0; i < 5; i++) this.alpha(0.05, () => { this.fill(ACCENT); this.doc.circle(cx, cy, rad - i * (rad / 6), 'F'); });
    this.doc.restoreGraphicsState();
  }
  stroke(c: RGB, w = 0.2) { this.doc.setDrawColor(...c).setLineWidth(w); }
  poly(points: [number, number][], style: 'F' | 'S' | 'FD' = 'F') {
    const [p0, ...rest] = points;
    let px = p0[0], py = p0[1];
    this.doc.lines(rest.map(([x, y]) => { const d = [x - px, y - py]; px = x; py = y; return d; }), p0[0], p0[1], [1, 1], style, true);
  }
  page() { this.doc.addPage(); this.y = TOP; }
  ensure(h: number) { if (this.y + h > BOTTOM) this.page(); }

  section(n: string, title: string, sub: string) {
    this.ensure(40);
    this.fill(ACCENT); this.doc.roundedRect(X, this.y, 9, 9, 2.2, 2.2, 'F');
    this.f(8, WHITE, 'b'); this.t(n, X + 4.5, this.y + 6, { align: 'center' });
    this.f(16, INK, 'b'); this.t(title, X + 13, this.y + 4.6);
    this.f(8.2, MUTED); this.t(sub, X + 13, this.y + 8.6);
    this.y += 15;
  }
  note(s: string, color: RGB = MUTED) {
    this.f(7.2, color);
    const lines = this.doc.splitTextToSize(pdfText(s), CW) as string[];
    this.ensure(lines.length * 3.5 + 3);
    this.doc.text(lines, X, this.y + 2.5); this.y += lines.length * 3.5 + 4;
  }
  /** KPI tile with a coloured edge. Value shrinks to fit so money is never cut off. */
  tile(r: Rect, label: string, value: string, sub?: string, color: RGB = INK, edge: RGB = ACCENT) {
    this.fill(PANEL); this.doc.roundedRect(r.x, r.y, r.w, r.h, 2, 2, 'F');
    this.fill(edge); this.doc.roundedRect(r.x, r.y + 3, 1.1, r.h - 6, 0.55, 0.55, 'F');
    this.f(6.4, MUTED, 's'); this.t(label.toUpperCase(), r.x + 5, r.y + 6.4, { charSpace: 0.25 });
    let size = 15;
    this.f(size, color, 'b');
    while (size > 6.5 && this.width(value) > r.w - 9) this.f((size -= 0.5), color, 'b');
    this.t(value, r.x + 5, r.y + (sub ? r.h - 8.2 : r.h - 5.6));
    if (sub) { this.f(6.8, MUTED); this.t(this.fit(sub, r.w - 9), r.x + 5, r.y + r.h - 3.6); }
  }
  tiles(items: { label: string; value: string; sub?: string; color?: RGB; edge?: RGB }[], cols = 3, h = 22) {
    const gap = 3.5, w = (CW - gap * (cols - 1)) / cols;
    items.forEach((it, i) => {
      if (i % cols === 0) this.ensure(h + gap);
      this.tile({ x: X + (i % cols) * (w + gap), y: this.y, w, h }, it.label, it.value, it.sub, it.color, it.edge ?? it.color ?? ACCENT);
      if (i % cols === cols - 1 || i === items.length - 1) this.y += h + gap;
    });
    this.y += 1.5;
  }
  /** Rounded panel with title; body gets the inner rectangle. Two cards share one row via x/w. */
  card(title: string, sub: string | undefined, h: number, body: (r: Rect) => void, at: { x?: number; w?: number; y?: number; advance?: boolean } = {}) {
    const x = at.x ?? X, w = at.w ?? CW, y = at.y ?? this.y;
    this.fill(PANEL); this.doc.roundedRect(x, y, w, h, 2.6, 2.6, 'F');
    this.f(8.6, INK, 'b'); this.t(title, x + 5, y + 7.2);
    if (sub) { this.f(6.8, MUTED); this.t(this.fit(sub, w - 10), x + 5, y + 11.2, {}); }
    body({ x: x + 5, y: y + (sub ? 15 : 12), w: w - 10, h: h - (sub ? 19 : 16) });
    if (at.advance !== false) this.y = y + h + 5;
  }
  pair(h: number, a: (x: number, w: number, y: number) => void, b: (x: number, w: number, y: number) => void) {
    this.ensure(h + 5);
    const w = (CW - 5) / 2, y = this.y;
    a(X, w, y); b(X + w + 5, w, y);
    this.y = y + h + 5;
  }
  private empty(r: Rect) { this.f(8.4, MUTED); this.t('No data in this period.', r.x, r.y + r.h / 2); }
  private frame(r: Rect, values: number[]) {
    const left = r.x + 12, right = r.x + r.w, top = r.y + 1, bottom = r.y + r.h - 6;
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const py = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    this.f(6.3, MUTED);
    for (const tk of ticks) {
      this.stroke(tk === 0 ? SILVER : PANEL2, tk === 0 ? 0.3 : 0.18);
      this.doc.line(left, py(tk), right, py(tk));
      this.t(compact(tk), left - 2, py(tk) + 0.9, { align: 'right' });
    }
    return { left, right, bottom, top, py };
  }
  line(r: Rect, data: S.Datum[], color: RGB = ACCENT, area: 'fill' | 'down' = 'fill') {
    if (!data.length) return this.empty(r);
    const values = data.map((d) => d.value);
    const fr = this.frame(r, area === 'down' ? [0, ...values] : values);
    const px = (i: number) => (data.length === 1 ? (fr.left + fr.right) / 2 : fr.left + (i / (data.length - 1)) * (fr.right - fr.left));
    const pts: [number, number][] = data.map((d, i) => [px(i), fr.py(d.value)]);
    const baseline = area === 'down' ? fr.py(0) : fr.bottom;
    if (data.length > 1) {
      this.alpha(0.13, () => { this.fill(color); this.poly([...pts, [pts[pts.length - 1][0], baseline], [pts[0][0], baseline]]); });
      this.stroke(color, 0.5); this.doc.setLineJoin('round').setLineCap('round');
      for (let i = 1; i < pts.length; i++) this.doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    const last = pts[pts.length - 1];
    this.fill(WHITE); this.stroke(color, 0.6); this.doc.circle(last[0], last[1], 1.1, 'FD');
    this.f(6.3, MUTED);
    this.t(data[0].label, fr.left, fr.bottom + 4.4);
    if (data.length > 1) this.t(data[data.length - 1].label, fr.right, fr.bottom + 4.4, { align: 'right' });
    // End-value tag
    const tag = data[data.length - 1].display; this.f(6.8, WHITE, 'b');
    const tw = this.width(tag) + 4;
    const tx = Math.min(Math.max(last[0] - tw / 2, fr.left), fr.right - tw), ty = last[1] - 7 < fr.top ? last[1] + 2.5 : last[1] - 7;
    this.fill(color); this.doc.roundedRect(tx, ty, tw, 4.6, 1.2, 1.2, 'F'); this.t(tag, tx + 2, ty + 3.2);
  }
  bars(r: Rect, data: S.Datum[], neutral = false) {
    if (!data.length || data.every((d) => d.value === 0)) return this.empty(r);
    const fr = this.frame(r, [0, ...data.map((d) => d.value)]);
    const slot = (fr.right - fr.left) / data.length, bw = Math.max(0.8, Math.min(8, slot * 0.64));
    const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor((fr.right - fr.left) / 17))));
    data.forEach((d, i) => {
      const x = fr.left + i * slot + (slot - bw) / 2, y0 = fr.py(0), y1 = fr.py(d.value);
      this.fill(neutral ? ACCENT : d.value >= 0 ? POS : NEG);
      if (d.value) this.doc.roundedRect(x, Math.min(y0, y1), bw, Math.max(0.4, Math.abs(y1 - y0)), Math.min(0.9, bw / 2.5), Math.min(0.9, bw / 2.5), 'F');
      if (i % every === 0) { this.f(6.1, MUTED); this.t(d.label, x + bw / 2, fr.bottom + 4.4, { align: 'center' }); }
    });
  }
  legend(x: number, y: number, items: [string, RGB][]) {
    let cx = x; this.f(6.6, MUTED);
    for (const [label, c] of items) { this.fill(c); this.doc.circle(cx, y - 0.9, 0.9, 'F'); this.t(label, cx + 2, y); cx += this.width(label) + 7; }
  }
  /** Horizontal ranked bars: label and detail on the left, value on the right. */
  hbars(r: Rect, rows: S.BreakdownDatum[], max = 8) {
    const list = rows.slice(0, max);
    if (!list.length) return this.empty(r);
    const top = Math.max(...list.map((d) => Math.abs(d.value)), 1e-9), rowH = 8.4;
    list.forEach((d, i) => {
      const y = r.y + i * rowH;
      this.f(7.6, INK, 's'); this.t(this.fit(d.label, r.w * 0.58), r.x, y + 2.6);
      this.f(6.5, MUTED); this.t(this.fit(d.note, r.w * 0.58), r.x, y + 5.7);
      this.f(7.6, signColor(d.value), 'b'); this.t(d.display, r.x + r.w, y + 2.6, { align: 'right' });
      const bx = r.x + r.w * 0.6, bw = r.w * 0.4;
      this.fill(PANEL2); this.doc.roundedRect(bx, y + 3.6, bw, 1.8, 0.9, 0.9, 'F');
      this.fill(d.value >= 0 ? POS : NEG); this.doc.roundedRect(bx, y + 3.6, Math.max(1, (Math.abs(d.value) / top) * bw), 1.8, 0.9, 0.9, 'F');
    });
    if (rows.length > max) { this.f(6.5, MUTED); this.t(`+ ${rows.length - max} more`, r.x, r.y + list.length * rowH + 2); }
  }
  donut(r: Rect, wins: number, losses: number, even: number) {
    const total = wins + losses + even;
    if (!total) return this.empty(r);
    const rad = Math.min(r.h / 2, 19), cx = r.x + rad + 1, cy = r.y + r.h / 2, hole = rad * 0.64;
    const parts: [string, number, RGB][] = [['Winning', wins, POS], ['Losing', losses, NEG], ['Break-even', even, SILVER]];
    let a0 = -Math.PI / 2;
    for (const [, n, c] of parts) {
      if (!n) continue;
      const sweep = Math.min((n / total) * Math.PI * 2, Math.PI * 2 - 0.0001), steps = Math.max(2, Math.ceil(sweep * 24));
      const outer: [number, number][] = [], inner: [number, number][] = [];
      for (let i = 0; i <= steps; i++) {
        const a = a0 + (sweep * i) / steps;
        outer.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); inner.unshift([cx + Math.cos(a) * hole, cy + Math.sin(a) * hole]);
      }
      this.fill(c); this.stroke(PANEL, 0.6);
      this.poly([...outer, ...inner], 'FD');
      a0 += sweep;
    }
    this.fill(PANEL); this.doc.circle(cx, cy, hole - 0.3, 'F');
    this.f(11, INK, 'b'); this.t(`${((wins / total) * 100).toFixed(0)}%`, cx, cy + 1.2, { align: 'center' });
    this.f(5.8, MUTED); this.t('WIN RATE', cx, cy + 5, { align: 'center' });
    parts.forEach(([name, n, c], k) => {
      const ly = r.y + r.h / 2 - 9 + k * 9, lx = cx + rad + 9;
      this.fill(c); this.doc.roundedRect(lx, ly - 2.4, 2.8, 2.8, 0.7, 0.7, 'F');
      this.f(8, INK, 's'); this.t(name, lx + 5, ly);
      this.f(7, MUTED); this.t(`${n} trade${n === 1 ? '' : 's'} · ${((n / total) * 100).toFixed(1)}%`, lx + 5, ly + 3.8);
    });
  }
  table(head: string[], body: RowInput[], opts: { right?: number[]; signed?: number[]; widths?: number[]; size?: number; bold?: number[]; colour?: Record<number, (v: string) => RGB | null> } = {}) {
    this.ensure(22);
    autoTable(this.doc, {
      startY: this.y, head: [head.map(pdfText)], body: (body as string[][]).map((r) => r.map((c) => pdfText(c))),
      margin: { top: TOP, bottom: H - BOTTOM, left: X, right: X }, showHead: 'everyPage', rowPageBreak: 'avoid', theme: 'plain',
      styles: { font: 'Inter', fontSize: opts.size ?? 7.8, cellPadding: { top: 2.3, bottom: 2.3, left: 2, right: 2 }, textColor: INK, overflow: 'linebreak', lineColor: LINE, lineWidth: { bottom: 0.15 } },
      headStyles: { fillColor: PANEL2, textColor: MUTED, fontStyle: 'bold', fontSize: 6.4, cellPadding: { top: 2.6, bottom: 2.6, left: 2, right: 2 }, lineWidth: 0 },
      alternateRowStyles: { fillColor: [251, 251, 253] },
      columnStyles: Object.fromEntries(head.map((_, i) => [i, { halign: opts.right?.includes(i) ? 'right' as const : 'left' as const, ...(opts.widths ? { cellWidth: opts.widths[i] } : {}), ...(opts.bold?.includes(i) ? { fontStyle: 'bold' as const } : {}) }])),
      didParseCell: (c) => {
        if (c.section === 'head') { c.cell.text = c.cell.text.map((s) => s.toUpperCase()); return; }
        const s = String(c.cell.raw);
        if (opts.signed?.includes(c.column.index)) { c.cell.styles.textColor = s.startsWith('+') ? POS : s.startsWith('-') ? NEG : INK; c.cell.styles.fontStyle = 'bold'; }
        const custom = opts.colour?.[c.column.index]?.(s);
        if (custom) { c.cell.styles.textColor = custom; c.cell.styles.fontStyle = 'bold'; }
      },
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }
  /** Quote-style panel for written notes. */
  prose(label: string, body: string) {
    this.f(8.4, INK);
    const lines = this.doc.splitTextToSize(pdfText(body), CW - 12) as string[];
    let i = 0;
    while (i < lines.length) {
      this.ensure(22);
      const room = Math.floor((BOTTOM - this.y - 14) / 4.3), chunk = lines.slice(i, i + Math.max(2, room)), h = chunk.length * 4.3 + 11;
      this.fill(PANEL); this.doc.roundedRect(X, this.y, CW, h, 2.4, 2.4, 'F');
      this.fill(ACCENT_L); this.doc.roundedRect(X, this.y + 3, 1.1, h - 6, 0.55, 0.55, 'F');
      if (i === 0) { this.f(6.4, MUTED, 's'); this.t(label.toUpperCase(), X + 6, this.y + 5.6, { charSpace: 0.25 }); }
      this.f(8.4, INK); this.doc.text(chunk, X + 6, this.y + 10.4);
      this.y += h + 3; i += chunk.length;
    }
  }
  private emblem(x: number, y: number, size: number, color: RGB = ACCENT_L, k = 1) {
    const s = size / 100;
    const draw = (pts: [number, number][], close: boolean, width: number) => {
      this.stroke(color, width * s * k);
      for (let i = 1; i < pts.length; i++) this.doc.line(x + pts[i - 1][0] * s, y + pts[i - 1][1] * s, x + pts[i][0] * s, y + pts[i][1] * s);
      if (close) this.doc.line(x + pts[pts.length - 1][0] * s, y + pts[pts.length - 1][1] * s, x + pts[0][0] * s, y + pts[0][1] * s);
    };
    this.doc.setLineCap('round').setLineJoin('round');
    draw(brand.emblem.frame, true, 4.5);
    brand.emblem.glyph.forEach((g) => draw(g, false, 7));
    this.doc.setLineCap('butt').setLineJoin('miter');
  }

  /** Full-bleed cover. The candlestick field is real: weekly (or monthly) candles of the account's equity curve. */
  coverPage(o: { kicker: string; title: string; period: string; lines: string[]; stats: { label: string; value: string; color?: RGB }[]; curve: EquityPoint[]; opening: D }) {
    this.cover = true;
    this.fill(NIGHT); this.doc.rect(0, 0, W, H, 'F');
    for (let i = 0; i < 9; i++) this.alpha(0.028, () => { this.fill(ACCENT_L); this.doc.circle(150, 62, 92 - i * 9.5, 'F'); });
    this.emblem(X - 1, 22, 20);
    this.f(18, WHITE, 'b'); this.t(brand.name, X + 24, 31.5, { charSpace: 3 });
    this.f(7, SILVER, 's'); this.t(brand.category.toUpperCase(), X + 24, 37, { charSpace: 1.8 });
    this.f(8.5, ACCENT_L, 'b'); this.t(o.kicker.toUpperCase(), X, 78, { charSpace: 1.6 });
    this.f(34, WHITE, 'b');
    const titleLines = this.doc.splitTextToSize(pdfText(o.title), CW - 10) as string[];
    this.doc.text(titleLines, X, 92); const ty = 92 + titleLines.length * 13;
    this.stroke(ACCENT_L, 0.8); this.doc.line(X, ty + 2, X + 22, ty + 2);
    this.f(12, SILVER); this.t(o.period, X, ty + 12);
    o.lines.forEach((l, i) => { this.f(9, [140, 140, 160]); this.t(this.fit(l, CW), X, ty + 20 + i * 5.4); });
    const sy = Math.max(166, ty + 20 + o.lines.length * 5.4 + 8), colW = CW / o.stats.length;
    o.stats.forEach((s, i) => {
      const x = X + i * colW;
      if (i) { this.stroke([40, 40, 56], 0.2); this.doc.line(x - 3, sy - 3, x - 3, sy + 12); }
      this.f(6.4, [130, 130, 150], 's'); this.t(s.label.toUpperCase(), x, sy, { charSpace: 0.3 });
      let size = 17; this.f(size, s.color ?? WHITE, 'b');
      while (size > 8 && this.width(s.value) > colW - 10) this.f((size -= 0.5), s.color ?? WHITE, 'b');
      this.t(s.value, x, sy + 9);
    });
    // Candle field
    const pts = o.curve; const baseY = 262, topY = Math.max(196, sy + 20);
    if (pts.length >= 2) {
      const groups = new Map<string, EquityPoint[]>();
      const useMonth = new Set(pts.map((p) => periodKey(p.day, 'week'))).size > 40;
      for (const p of pts) { const k = periodKey(p.day, useMonth ? 'month' : 'week'); groups.set(k, [...(groups.get(k) ?? []), p]); }
      let prev = o.opening.toNumber();
      const candles = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => {
        const eq = g.map((p) => p.equity.toNumber()), open = prev, close = eq[eq.length - 1];
        prev = close; return { open, close, high: Math.max(open, ...eq), low: Math.min(open, ...eq) };
      });
      const lo = Math.min(...candles.map((c) => c.low)), hi = Math.max(...candles.map((c) => c.high)), span = hi - lo || 1;
      const y = (v: number) => baseY - ((v - lo) / span) * (baseY - topY);
      const slot = CW / candles.length, bw = Math.min(5, slot * 0.58);
      for (let g = 0; g < 5; g++) { this.stroke([26, 26, 40], 0.15); this.doc.line(X, topY + (g * (baseY - topY)) / 4, X + CW, topY + (g * (baseY - topY)) / 4); }
      candles.forEach((c, i) => {
        const col = c.close >= c.open ? POS : NEG, cx = X + i * slot + slot / 2;
        this.stroke(col, 0.3); this.doc.line(cx, y(c.high), cx, y(c.low));
        this.fill(col); const top = Math.min(y(c.open), y(c.close)); this.doc.roundedRect(cx - bw / 2, top, bw, Math.max(0.5, Math.abs(y(c.open) - y(c.close))), 0.5, 0.5, 'F');
        this.alpha(0.1, () => { this.fill(col); this.doc.rect(cx - bw / 2, y(c.low) + 1, bw, Math.max(0.5, (y(c.high) - y(c.low)) * 0.35), 'F'); });
      });
      this.f(6.2, [110, 110, 130]); this.t(`Equity candles · each = one ${useMonth ? 'month' : 'week'} · ${compact(lo)} to ${compact(hi)}`, X, baseY + 6);
    }
  }

  /** Header and footer are stamped last so every page, including table overflow pages, carries them. */
  finish(): jsPDF {
    const n = this.doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      this.doc.setPage(p);
      const onCover = this.cover && p === 1;
      if (!onCover) {
        this.emblem(X, 9.6, 7.6, ACCENT, 1);
        this.f(8.2, INK, 'b'); this.t(brand.fullName.toUpperCase(), X + 10.2, 13.6, { charSpace: 0.9 });
        this.f(7, MUTED); this.t(this.title, W - X, 12.4, { align: 'right' });
        this.stroke(LINE, 0.2); this.doc.line(X, 19.5, W - X, 19.5);
        this.stroke(ACCENT, 0.7); this.doc.line(X, 19.5, X + 16, 19.5);
      }
      const fc = onCover ? [96, 96, 116] as RGB : MUTED;
      if (!onCover) { this.stroke(LINE, 0.2); this.doc.line(X, 277, W - X, 277); }
      this.f(6.8, onCover ? SILVER : INK, 'b'); this.t(brand.fullName.toUpperCase(), X, 282, { charSpace: 0.5 });
      this.f(6.6, fc); this.t(brand.ownership, X, 286); this.t(brand.copyright, X, 289.6);
      this.f(6.8, fc); this.t(`${this.subtitle}   ·   Page ${p} of ${n}`, W - X, 282, { align: 'right' });
    }
    return this.doc;
  }
}

export interface PerformanceOptions { title: string; accountId: string; currency: string; range: DateRange; tz: string; generatedOn: string }

export function buildPerformanceReport(data: Dataset, o: PerformanceOptions): jsPDF {
  const chosen = data.accounts.find((a) => a.id === o.accountId);
  const currency = chosen?.currency ?? (data.accounts.some((a) => a.currency === o.currency) ? o.currency : data.accounts[0].currency);
  const accounts = chosen ? [chosen] : data.accounts.filter((a) => a.currency === currency);
  const ids = new Set(accounts.map((a) => a.id));
  const trades = buildTrades(data, o.tz).filter((t) => ids.has(t.accountId));
  const starting = new Map(accounts.map((a) => [a.id, new Dec(a.starting_balance)]));
  const a: Analysis = analyse({ trades, opening: sum([...starting.values()]), range: o.range });
  const s = a.summary;
  const money = (v: D | null, signed = false) => fmtMoney(v, currency, signed);
  const period = o.range.from || o.range.to ? `${o.range.from ? fmtDay(o.range.from) : 'Start'} to ${o.range.to ? fmtDay(o.range.to) : fmtDay(o.generatedOn)}` : 'All recorded history';
  const r = new Report(o.title, period);

  // Cover (page 1): brand, period, account, headline figures
  r.coverPage({
    kicker: 'Performance report', title: o.title, period,
    lines: [`Account: ${accounts.map((x) => `${x.name}${x.broker ? ` · ${x.broker}` : ''}`).join(', ')}`, `Reporting currency: ${currency}`, `Generated ${fmtDay(o.generatedOn)} · time zone ${o.tz}`],
    stats: [
      { label: 'Net P&L', value: money(a.realisedNet, true), color: a.realisedNet.gt(0) ? [64, 200, 140] : a.realisedNet.lt(0) ? [236, 110, 120] : WHITE },
      { label: 'Win rate', value: fmtPct(s.winRate) }, { label: 'Profit factor', value: fmtNum(s.profitFactor) },
      { label: 'Max drawdown', value: a.drawdown.pct ? `${a.drawdown.pct.toFixed(2)}%` : money(a.drawdown.amount) }, { label: 'Trades', value: String(s.total) },
    ],
    curve: a.curve, opening: a.opening,
  });

  // 1: Executive summary
  r.page(); r.section('01', 'Executive summary', 'Headline results for the reporting period');
  r.fill(NIGHT); r.doc.roundedRect(X, r.y, CW, 38, 3, 3, 'F');
  r.glow({ x: X, y: r.y, w: CW, h: 38 }, X + CW - 8, r.y + 4, 32);
  r.f(6.8, SILVER, 's'); r.t('TOTAL NET P&L', X + 7, r.y + 9, { charSpace: 0.4 });
  const heroColor: RGB = a.realisedNet.gt(0) ? [64, 200, 140] : a.realisedNet.lt(0) ? [236, 110, 120] : WHITE;
  let hs = 27; r.f(hs, heroColor, 'b'); while (hs > 12 && r.width(money(a.realisedNet, true)) > 100) r.f((hs -= 1), heroColor, 'b');
  r.t(money(a.realisedNet, true), X + 7, r.y + 24);
  r.f(7.4, SILVER); r.t(`Gross ${money(a.realisedGross, true)}  ·  Costs ${money(a.fees)}  ·  ${s.total} closed trades`, X + 7, r.y + 32);
  if (a.curve.length > 1) {
    const eq = a.curve.map((p) => p.equity.toNumber()), lo = Math.min(...eq), span = Math.max(...eq) - lo || 1, x0 = X + 118, w0 = 54, y0 = r.y + 10, h0 = 22;
    const pts: [number, number][] = eq.map((v, i) => [x0 + (i / (eq.length - 1)) * w0, y0 + h0 - ((v - lo) / span) * h0]);
    r.alpha(0.2, () => { r.fill(ACCENT_L); r.poly([...pts, [x0 + w0, y0 + h0], [x0, y0 + h0]]); });
    r.stroke(ACCENT_L, 0.5); for (let i = 1; i < pts.length; i++) r.doc.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  }
  r.y += 43;
  r.tiles([
    { label: 'Win rate', value: fmtPct(s.winRate), sub: `${s.wins} won · ${s.losses} lost · ${s.breakeven} even`, edge: POS },
    { label: 'Profit factor', value: fmtNum(s.profitFactor), sub: !s.profitFactor && s.total ? 'Undefined: no losing trades' : 'Gross profit / gross loss', edge: ACCENT },
    { label: 'Expectancy / trade', value: money(s.expectancy, true), color: signColor(s.expectancy), edge: signColor(s.expectancy) },
    { label: 'Maximum drawdown', value: money(a.drawdown.amount), sub: a.drawdown.pct ? `${a.drawdown.pct.toFixed(2)}% from peak` : undefined, edge: NEG },
    { label: 'Average winner', value: money(s.avgWin, true), color: POS, edge: POS },
    { label: 'Average loser', value: money(s.avgLoss, true), color: NEG, edge: NEG },
    { label: 'Opening balance', value: money(a.opening), edge: SILVER },
    { label: 'Closing balance', value: money(a.opening.plus(a.realisedNet)), edge: SILVER },
    { label: 'Average holding time', value: fmtDuration(s.avgHoldMs), edge: SILVER },
  ]);
  const days = S.periodSeries(a.closures, 'day', currency), bestDay = [...days].sort((x, y) => y.value - x.value)[0], worstDay = [...days].sort((x, y) => x.value - y.value)[0];
  const ranked = [...a.closed].sort((x, y) => y.net.comparedTo(x.net)), best = ranked[0], worst = ranked[ranked.length - 1];
  r.card('Highlights', 'Best and worst results in the period', 40, (b) => {
    const rows: [string, string, string][] = [
      ['Best trade', best ? `${best.symbol} ${best.direction.toUpperCase()}` : '—', best ? money(best.net, true) : '—'],
      ['Worst trade', worst ? `${worst.symbol} ${worst.direction.toUpperCase()}` : '—', worst ? money(worst.net, true) : '—'],
      ['Best day', bestDay?.label ?? '—', bestDay?.display ?? '—'], ['Worst day', worstDay?.label ?? '—', worstDay?.display ?? '—'],
      ['Longest winning run', `${s.streak.longestWin} trades`, ''], ['Longest losing run', `${s.streak.longestLoss} trades`, ''],
    ];
    rows.forEach(([k, v, m], i) => {
      const col = i % 2, row = Math.floor(i / 2), x = b.x + col * (b.w / 2 + 2), y = b.y + row * 8.4;
      r.f(6.5, MUTED, 's'); r.t(k.toUpperCase(), x, y + 2.4, { charSpace: 0.2 });
      r.f(8.2, INK, 'b'); r.t(v, x, y + 6.4);
      if (m) { r.f(8.2, signColor(Number(m.replace(/[^0-9.+-]/g, '')) * (m.includes('-') ? -1 : 1) || 0), 'b'); r.t(m.replace(/^\+?-?/, (g) => g), x + b.w / 2 - 6, y + 6.4, { align: 'right' }); }
    });
  });
  r.note('Net = gross less commission, swap and other fees. Money totals are booked on the date of each closing transaction. Win rate, profit factor and expectancy use fully closed trades by final close date. Profit factor is shown as a dash when there are no losing trades. These figures are calculated from your own records and do not replace broker or prop-firm statements.');

  // 2: Equity performance
  r.page(); r.section('02', 'Equity performance', 'How the account balance developed');
  r.card('Equity curve', `Realised balance after each closing transaction · ${currency}`, 84, (b) => r.line(b, S.equitySeries(a, currency)));
  r.card('Daily net P&L', 'Latest 45 days with closed trades', 60, (b) => { r.bars(b, days.slice(-45)); r.legend(b.x + b.w - 28, b.y - 4.6, [['Profit', POS], ['Loss', NEG]]); });
  r.card('Weekly net P&L', 'Latest 26 weeks', 60, (b) => r.bars(b, S.periodSeries(a.closures, 'week', currency).slice(-26)));
  const byMonth = new Map<string, D>();
  for (const c of a.closures) byMonth.set(c.day.slice(0, 7), (byMonth.get(c.day.slice(0, 7)) ?? new Dec(0)).plus(c.net));
  if (byMonth.size) {
    r.ensure(30); r.f(10, INK, 'b'); r.t('Growth by month', X, r.y + 4); r.y += 8;
    let balance = a.opening;
    r.table(['Month', 'Net P&L', 'Return on opening balance', 'Closing balance'], [...byMonth].sort().map(([m, net]) => {
      const pct = balance.gt(0) ? net.div(balance).times(100) : null;
      balance = balance.plus(net);
      return [fmtDay(m), money(net, true), fmtPct(pct, 2), money(balance)];
    }), { right: [1, 2, 3], signed: [1], bold: [0] });
  }

  // 3: Trade analytics
  r.page(); r.section('03', 'Trade analytics', 'Where results come from');
  r.pair(50,
    (x, w, y) => r.card('Win / loss distribution', 'Closed trades', 50, (b) => r.donut(b, s.wins, s.losses, s.breakeven), { x, w, y, advance: false }),
    (x, w, y) => r.card('Average result', 'Per closed trade', 50, (b) => {
      const rows: [string, string, RGB][] = [['Average winner', money(s.avgWin, true), POS], ['Average loser', money(s.avgLoss, true), NEG], ['Expectancy', money(s.expectancy, true), signColor(s.expectancy)], ['Avg holding time', fmtDuration(s.avgHoldMs), INK]];
      rows.forEach(([k, v, c], i) => { r.f(6.5, MUTED, 's'); r.t(k.toUpperCase(), b.x, b.y + i * 7.4 + 2, { charSpace: 0.2 }); r.f(9.4, c, 'b'); r.t(v, b.x + b.w, b.y + i * 7.4 + 2.4, { align: 'right' }); r.stroke(PANEL2, 0.2); r.doc.line(b.x, b.y + i * 7.4 + 4.4, b.x + b.w, b.y + i * 7.4 + 4.4); });
    }, { x, w, y, advance: false }));
  const pairBars = (t1: string, d1: S.BreakdownDatum[], t2: string, d2: S.BreakdownDatum[], sub1: string, sub2: string) => {
    const n = Math.min(8, Math.max(d1.length, d2.length, 1)), h = 18 + n * 8.4;
    r.pair(h, (x, w, y) => r.card(t1, sub1, h, (b) => r.hbars(b, d1), { x, w, y, advance: false }), (x, w, y) => r.card(t2, sub2, h, (b) => r.hbars(b, d2), { x, w, y, advance: false }));
  };
  pairBars('Instruments', S.byInstrument(a.closed, currency), 'Strategies', S.byStrategy(a.closed, currency), 'Net P&L, trades and win rate', 'Net P&L, trades and win rate');
  pairBars('Trading session', S.bySession(a.closed, currency), 'Day of week', S.byWeekday(a.closed, currency), 'By session recorded on entry', 'By day the trade was opened');
  const hold = S.byHolding(a.closed, currency);
  r.card('Holding time', `Average ${fmtDuration(s.avgHoldMs)}`, 18 + Math.max(1, Math.min(6, hold.length)) * 8.4, (b) => r.hbars(b, hold, 6));

  // 4: Risk analysis
  r.page(); r.section('04', 'Risk analysis', 'Drawdown, reward-to-risk and consistency');
  r.card('Drawdown from peak', `Maximum ${money(a.drawdown.amount)}${a.drawdown.pct ? ` · ${a.drawdown.pct.toFixed(2)}%` : ''}`, 62, (b) => r.line(b, S.drawdownSeries(a, currency), NEG, 'down'));
  r.pair(60,
    (x, w, y) => r.card('Reward-to-risk (R)', 'Result as a multiple of planned risk, trades', 60, (b) => r.bars(b, S.rDistribution(a.closed), true), { x, w, y, advance: false }),
    (x, w, y) => r.card('Risk per trade', 'Planned risk as % of starting balance, trades', 60, (b) => r.bars(b, S.riskDistribution(a.closed, starting), true), { x, w, y, advance: false }));
  const rc = S.riskConsistency(a.closed);
  r.tiles([
    { label: 'Average planned risk', value: money(rc.average) }, { label: 'Smallest / largest', value: rc.min ? `${money(rc.min)} / ${money(rc.max)}` : '—' }, { label: 'Mean deviation', value: money(rc.meanDeviation), sub: 'Lower means steadier sizing' },
    { label: 'Average planned R:R', value: s.avgPlannedRR ? `${fmtNum(s.avgPlannedRR)} : 1` : '—', sub: `${s.rrSample} trades with stop and target` }, { label: 'Average realised R', value: s.avgRealisedR ? `${fmtNum(s.avgRealisedR)}R` : '—', sub: `${s.rSample} trades with planned risk` },
    { label: 'Current open risk', value: money(sum(a.open.flatMap((t) => (t.openRisk ? [t.openRisk] : []))))},
  ], 3, 21);
  r.note(`Planned risk was recorded on ${rc.count} of ${s.total} closed trades. Open positions below reflect the position today, not the end of the reporting period.`);
  r.table(['Open instrument', 'Side', 'Opened', 'Open risk', 'Unrealised (manual)'], a.open.length
    ? a.open.map((t) => [t.symbol, t.direction.toUpperCase(), fmtDay(t.openDay), money(t.openRisk), money(t.unrealised, true)])
    : [['No open positions', '', '', '', '']], { right: [3, 4], signed: [4], bold: [0], colour: { 1: (v) => (v === 'BUY' ? POS : v === 'SELL' ? NEG : null) } });

  // 5: Ledger
  r.page(); r.section('05', 'Trade ledger', 'Every trade in the reporting period');
  const raw = new Map(data.trades.map((t) => [t.id, t]));
  const ledger = trades.filter((t) => inRange(t.openDay, o.range) || t.closures.some((c) => inRange(c.day, o.range))).sort((x, y) => x.openedAt.getTime() - y.openedAt.getTime());
  r.table(['Opened', 'Closed', 'Asset', 'Side', 'Qty', 'Entry', 'Exit (avg)', 'Net P&L', 'Strategy', 'Status'], ledger.length ? ledger.map((t) => {
    const cs = data.closures.filter((c) => c.trade_id === t.id);
    const q = sum(cs.map((c) => new Dec(c.quantity)));
    const exit = q.gt(0) ? sum(cs.map((c) => new Dec(c.exit_price).times(c.quantity))).div(q).toDecimalPlaces(5).toString() : '—';
    return [fmtDay(t.openDay), t.closeDay ? fmtDay(t.closeDay) : '—', t.symbol, t.direction.toUpperCase(), fmtPlain(raw.get(t.id)!.quantity), fmtPlain(raw.get(t.id)!.entry_price), exit,
      t.status !== 'closed' && t.status !== 'partial' ? '—' : money(t.net, true).replace(`${currency} `, ''), t.strategy, t.status[0].toUpperCase() + t.status.slice(1)];
  }) : [['No trades in this period', '', '', '', '', '', '', '', '', '']], {
    right: [4, 5, 6, 7], signed: [7], size: 7, widths: [18, 18, 19, 10, 11, 19, 19, 23, 24, 19], bold: [2],
    colour: { 3: (v) => (v === 'BUY' ? POS : v === 'SELL' ? NEG : null), 9: (v) => (v === 'Open' ? ACCENT : v === 'Partial' ? WARN : null) },
  });
  r.note(`Net P&L in ${currency}. Exit is the quantity-weighted average of closing transactions. For a partly closed trade the figure is the amount realised so far.`);
  return r.finish();
}

export function buildTradeReport(data: Dataset, tradeId: string, tz: string): jsPDF {
  const t = data.trades.find((x) => x.id === tradeId)!;
  const a = buildTrades(data, tz).find((x) => x.id === tradeId)!;
  const account = data.accounts.find((x) => x.id === t.account_id)!;
  const money = (v: string | D | null, signed = false) => fmtMoney(v === null ? null : new Dec(v), account.currency, signed);
  const r = new Report('Individual trade report', `${a.symbol} · ${fmtDay(a.openDay)}`);
  const buy = t.direction === 'buy', statusLabel = ({ pending: `PENDING ${t.order_type.toUpperCase()} ORDER`, open: 'OPEN', partial: 'PARTIALLY CLOSED', closed: 'CLOSED', cancelled: 'CANCELLED ORDER' } as Record<string, string>)[t.status];
  // Hero band
  r.fill(NIGHT); r.doc.roundedRect(X, r.y, CW, 40, 3, 3, 'F');
  r.glow({ x: X, y: r.y, w: CW, h: 40 }, X + CW - 6, r.y + 2, 30);
  r.f(24, WHITE, 'b'); r.t(a.symbol, X + 7, r.y + 17);
  const cw = r.width(a.symbol); r.fill(buy ? POS : NEG); r.doc.roundedRect(X + 11 + cw, r.y + 9.4, 14, 6.6, 1.6, 1.6, 'F');
  r.f(7.2, WHITE, 'b'); r.t(t.direction.toUpperCase(), X + 18 + cw, r.y + 14, { align: 'center' });
  r.f(7.6, SILVER); r.t(`${account.name} · ${account.currency} · ${statusLabel}`, X + 7, r.y + 25);
  r.f(7.2, SILVER); r.t(`Opened ${fmtDateTime(t.opened_at, t.timezone)} (${t.timezone})`, X + 7, r.y + 31);
  const net = t.status !== 'closed' && t.status !== 'partial' ? statusLabel === 'OPEN' ? 'Open' : 'Not filled' : money(t.net_pnl, true);
  r.f(6.6, SILVER, 's'); r.t('NET REALISED P&L', X + CW - 7, r.y + 12, { align: 'right', charSpace: 0.3 });
  let ns = 20; const nc: RGB = a.net.gt(0) ? [64, 200, 140] : a.net.lt(0) ? [236, 110, 120] : WHITE; r.f(ns, nc, 'b'); while (ns > 10 && r.width(net) > 82) r.f((ns -= 1), nc, 'b');
  r.t(net, X + CW - 7, r.y + 24, { align: 'right' });
  r.f(7, SILVER); r.t(`Gross ${t.status !== 'closed' && t.status !== 'partial' ? '—' : money(t.gross_pnl, true)} · costs ${money(t.total_fees)}`, X + CW - 7, r.y + 31, { align: 'right' });
  r.y += 46;
  r.tiles([
    { label: 'Planned risk', value: money(t.planned_risk), sub: `Potential reward ${money(t.potential_reward)}`, edge: NEG },
    { label: 'Planned R:R', value: a.plannedRR ? `${fmtNum(a.plannedRR)} : 1` : '—', sub: a.plannedRisk?.gt(0) && a.status === 'closed' ? `Realised ${fmtNum(a.net.div(a.plannedRisk))}R` : undefined, edge: ACCENT },
    { label: 'Holding time', value: fmtDuration(a.closedAt ? a.closedAt.getTime() - a.openedAt.getTime() : null), edge: SILVER },
  ]);
  r.f(10, INK, 'b'); r.t('Entry details', X, r.y + 4); r.y += 8;
  const facts: [string, string][] = [
    ['Entry price', fmtPlain(t.entry_price)], ['Quantity', fmtPlain(t.quantity)], ['Remaining', fmtPlain(t.remaining_quantity)], ['Stop loss', fmtPlain(t.stop_loss)], ['Take profit', fmtPlain(t.take_profit)],
    ['Strategy', a.strategy], ['Setup', t.setup_type ?? '—'], ['Session', t.session ? SESSIONS[t.session] : '—'], ['Timeframe', t.timeframe ?? '—'], ['Plan followed', t.plan_followed ?? '—'],
    ['Emotion before', t.emotion_before ?? '—'], ['Confidence', t.confidence ? `${t.confidence} / 5` : '—'],
  ];
  r.card('', undefined, Math.ceil(facts.length / 3) * 11 + 6, (b) => {
    facts.forEach(([k, v], i) => { const x = b.x - 2 + (i % 3) * (b.w / 3 + 1.3), y = b.y - 8 + Math.floor(i / 3) * 11; r.f(6.2, MUTED, 's'); r.t(k.toUpperCase(), x, y + 2.8, { charSpace: 0.2 }); r.f(8.6, INK, 'b'); r.t(r.fit(v, b.w / 3 - 3), x, y + 7); });
  });
  if (t.entry_reason) r.prose('Entry justification', t.entry_reason);
  if (t.confirmation) r.prose('Technical confirmation', t.confirmation);
  if (t.market_conditions) r.prose('Market conditions', t.market_conditions);
  const closures = data.closures.filter((c) => c.trade_id === t.id).sort((x, y) => x.closed_at.localeCompare(y.closed_at));
  r.ensure(36); r.f(10, INK, 'b'); r.t('Closing transactions', X, r.y + 4); r.y += 8;
  r.table(['Time', 'Qty', 'Exit', 'Gross', 'Costs', 'Net', 'Method / reason'], closures.length ? closures.map((c) => [
    fmtDateTime(c.closed_at, t.timezone), fmtPlain(c.quantity), fmtPlain(c.exit_price), money(c.gross_pnl, true), money(new Dec(c.commission).plus(c.swap).plus(c.other_fees)), money(c.net_pnl, true),
    `${CLOSE_METHODS[c.close_method]} / ${CLOSE_REASONS[c.close_reason]}`]) : [['Position is open', '', '', '', '', '', '']], { right: [1, 2, 3, 4, 5], signed: [3, 5], size: 7.2 });
  for (const c of closures) {
    if (c.reflection) r.prose('Post-trade reflection', c.reflection);
    if (c.lessons) r.prose('Lesson learned', c.lessons);
  }
  const tags = data.assignments.filter((x) => x.trade_id === t.id).map((x) => data.tags.find((g) => g.id === x.tag_id)?.label).filter(Boolean);
  if (tags.length) r.prose('Behaviour observations', tags.join('  ·  '));
  for (const j of data.journal.filter((x) => x.trade_id === t.id)) r.prose(`Journal · ${j.title}`, j.body || '—');
  r.note('Figures are calculated from your own records and do not replace broker statements.');
  return r.finish();
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const downloadPerformanceReport = (data: Dataset, o: PerformanceOptions) => buildPerformanceReport(data, o).save(`${slug(brand.name)}-${slug(o.title)}-${o.generatedOn}.pdf`);
export function downloadTradeReport(data: Dataset, tradeId: string, tz: string) {
  const t = data.trades.find((x) => x.id === tradeId)!;
  buildTradeReport(data, tradeId, tz).save(`${slug(brand.name)}-trade-${slug(data.instruments.find((i) => i.id === t.instrument_id)?.symbol ?? '')}-${t.opened_at.slice(0, 10)}.pdf`);
}
