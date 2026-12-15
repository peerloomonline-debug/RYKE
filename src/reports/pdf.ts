/** RYKE report generator. Everything is drawn as vectors and computed from the user's records. */
import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import { brand } from '../config/brand';
import { CLOSE_METHODS, CLOSE_REASONS, Dataset, SESSIONS } from '../data/types';
import { D, Dec, fmtMoney, fmtNum, fmtPct, fmtPlain, sum } from '../lib/finance/money';
import { Analysis, analyse, buildTrades } from '../lib/finance/metrics';
import * as S from '../lib/finance/series';
import { DateRange, fmtDateTime, fmtDay, fmtDuration, inRange } from '../lib/time';
import { compact, niceTicks } from '../lib/ticks';

const W = 210, H = 297, X = 16, CW = W - 2 * X, TOP = 30, BOTTOM = 272;
type RGB = [number, number, number];
const INK: RGB = [24, 24, 32], MUTED: RGB = [108, 108, 122], LINE: RGB = [220, 220, 228], PANEL: RGB = [247, 247, 250], NIGHT: RGB = [12, 12, 18];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const ACCENT = rgb(brand.colors.accentStrong), POS = rgb(brand.colors.positive), NEG = rgb(brand.colors.negative);
const signColor = (v: number | D | null): RGB => { const n = v === null ? 0 : Number(v); return n > 0 ? POS : n < 0 ? NEG : INK; };

/** The standard PDF fonts cover WinAnsi only; substitute the rest so nothing renders as garbage. */
export const pdfText = (s: string) => Array.from(s.replace(/→/g, '->').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/−/g, '-'))
  .map((ch) => { const c = ch.charCodeAt(0); return c === 9 || c === 10 || c === 13 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || '–—‘’“”•…€'.includes(ch) ? ch : '?'; }).join('');

class Report {
  doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  y = TOP;
  constructor(private title: string, private subtitle: string) {
    this.doc.setProperties({ title: `${brand.fullName} — ${title}`, author: brand.owner, creator: brand.fullName });
  }
  style(size: number, color: RGB = INK, bold = false) {
    this.doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...color);
  }
  text(s: string, x: number, y: number, opts?: { align?: 'left' | 'right' | 'center' }) { this.doc.text(pdfText(s), x, y, opts); }
  page() { this.doc.addPage(); this.y = TOP; }
  ensure(h: number) { if (this.y + h > BOTTOM) this.page(); }
  heading(s: string, keepWith = 30) {
    this.ensure(10 + keepWith);
    this.style(12.5, INK, true); this.text(s, X, this.y + 4);
    this.doc.setDrawColor(...ACCENT).setLineWidth(0.8).line(X, this.y + 6.5, X + 12, this.y + 6.5);
    this.y += 12;
  }
  note(s: string) {
    this.style(7.8, MUTED);
    const lines = this.doc.splitTextToSize(pdfText(s), CW) as string[];
    this.ensure(lines.length * 3.6 + 2);
    this.doc.text(lines, X, this.y + 2.5); this.y += lines.length * 3.6 + 4;
  }
  paragraph(label: string, body: string) {
    this.style(9);
    const lines = this.doc.splitTextToSize(pdfText(body), CW) as string[];
    this.ensure(14);
    this.style(8, MUTED, true); this.text(label.toUpperCase(), X, this.y + 3); this.y += 6;
    this.style(9);
    for (const line of lines) { this.ensure(4.6); this.doc.text(line, X, this.y + 3); this.y += 4.6; }
    this.y += 3;
  }
  /** Metric tiles; values shrink to fit so money is never cut off. */
  tiles(items: [string, string, RGB?][], cols = 3, h = 21) {
    const gap = 3, w = (CW - gap * (cols - 1)) / cols;
    items.forEach(([label, value, color], i) => {
      if (i % cols === 0) this.ensure(h + gap);
      const x = X + (i % cols) * (w + gap);
      this.doc.setFillColor(...PANEL).roundedRect(x, this.y, w, h, 1.2, 1.2, 'F');
      this.style(7.3, MUTED); this.text(label.toUpperCase(), x + 4, this.y + 6.5);
      let size = 14;
      this.style(size, color ?? INK, true);
      while (size > 6 && this.doc.getTextWidth(pdfText(value)) > w - 8) this.style((size -= 0.5), color ?? INK, true);
      this.text(value, x + 4, this.y + h - 6);
      if (i % cols === cols - 1 || i === items.length - 1) this.y += h + gap;
    });
    this.y += 2;
  }
  private frame(title: string, h: number, values: number[]) {
    this.ensure(h + 8);
    this.style(8, MUTED, true); this.text(title.toUpperCase(), X, this.y + 3);
    const top = this.y + 7, bottom = this.y + h - 1, left = X + 17, right = X + CW;
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const py = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    this.style(6.8, MUTED);
    for (const t of ticks) {
      this.doc.setDrawColor(...(t === 0 ? MUTED : LINE)).setLineWidth(0.15).line(left, py(t), right, py(t));
      this.text(compact(t), left - 2, py(t) + 1, { align: 'right' });
    }
    return { left, right, bottom, py, lo };
  }
  private empty(title: string) {
    this.ensure(16);
    this.style(8, MUTED, true); this.text(title.toUpperCase(), X, this.y + 3);
    this.style(8.5, MUTED); this.text('No data in this period.', X, this.y + 9); this.y += 15;
  }
  line(title: string, data: S.Datum[], color: RGB = ACCENT, h = 58) {
    if (!data.length) return this.empty(title);
    const f = this.frame(title, h, data.map((d) => d.value));
    const px = (i: number) => f.left + (data.length === 1 ? 0.5 : i / (data.length - 1)) * (f.right - f.left);
    this.doc.setDrawColor(...color).setLineWidth(0.45);
    for (let i = 1; i < data.length; i++) this.doc.line(px(i - 1), f.py(data[i - 1].value), px(i), f.py(data[i].value));
    if (data.length === 1) this.doc.setFillColor(...color).circle(px(0), f.py(data[0].value), 0.8, 'F');
    this.style(6.8, MUTED);
    this.text(data[0].label, f.left, f.bottom + 4.5);
    if (data.length > 1) this.text(data[data.length - 1].label, f.right, f.bottom + 4.5, { align: 'right' });
    this.y += h + 8;
  }
  bars(title: string, data: S.Datum[], neutral = false, h = 50) {
    if (!data.length || data.every((d) => d.value === 0)) return this.empty(title);
    const f = this.frame(title, h, [0, ...data.map((d) => d.value)]);
    const slot = (f.right - f.left) / data.length, bw = Math.min(9, slot * 0.66);
    const every = Math.max(1, Math.ceil(data.length / Math.floor((f.right - f.left) / 18)));
    data.forEach((d, i) => {
      const x = f.left + i * slot + (slot - bw) / 2;
      this.doc.setFillColor(...(neutral ? ACCENT : d.value >= 0 ? POS : NEG));
      if (d.value) this.doc.rect(x, Math.min(f.py(d.value), f.py(0)), bw, Math.abs(f.py(d.value) - f.py(0)), 'F');
      if (i % every === 0) { this.style(6.5, MUTED); this.text(d.label, x + bw / 2, f.bottom + 4.5, { align: 'center' }); }
    });
    this.y += h + 8;
  }
  donut(wins: number, losses: number, even: number) {
    const total = wins + losses + even;
    if (!total) return this.empty('Win / loss distribution');
    this.ensure(46);
    this.style(8, MUTED, true); this.text('WIN / LOSS DISTRIBUTION', X, this.y + 3);
    const cx = X + 20, cy = this.y + 25, r = 16, r2 = 10;
    const parts: [string, number, RGB][] = [['Winning', wins, POS], ['Losing', losses, NEG], ['Break-even', even, MUTED]];
    let angle = -Math.PI / 2;
    parts.forEach(([name, n, color], k) => {
      const sweep = (n / total) * Math.PI * 2, steps = Math.ceil((sweep / (Math.PI * 2)) * 120);
      this.doc.setFillColor(...color).setDrawColor(...color).setLineWidth(0.1);
      for (let i = 0; i < steps; i++) {
        const a = angle + (sweep * i) / steps, b = angle + (sweep * (i + 1)) / steps;
        const p = (t: number, rr: number) => [cx + Math.cos(t) * rr, cy + Math.sin(t) * rr] as const;
        const [ax, ay] = p(a, r), [bx, by] = p(b, r), [dx, dy] = p(b, r2), [ex, ey] = p(a, r2);
        this.doc.triangle(ax, ay, bx, by, dx, dy, 'FD'); this.doc.triangle(ax, ay, dx, dy, ex, ey, 'FD');
      }
      angle += sweep;
      this.doc.setFillColor(...color).rect(X + 46, this.y + 14 + k * 8, 3, 3, 'F');
      this.style(9); this.text(`${name}: ${n} (${((n / total) * 100).toFixed(1)}%)`, X + 52, this.y + 16.8 + k * 8);
    });
    this.y += 46;
  }
  table(head: string[], body: RowInput[], opts: { right?: number[]; signed?: number[]; widths?: number[]; size?: number } = {}) {
    autoTable(this.doc, {
      startY: this.y, head: [head.map(pdfText)],
      body: (body as string[][]).map((r) => r.map((c) => pdfText(c))),
      margin: { top: TOP, bottom: H - BOTTOM, left: X, right: X },
      showHead: 'everyPage', rowPageBreak: 'avoid', theme: 'plain',
      styles: { font: 'helvetica', fontSize: opts.size ?? 8, cellPadding: 1.8, textColor: INK, overflow: 'linebreak', lineColor: LINE, lineWidth: { bottom: 0.1 } },
      headStyles: { fillColor: NIGHT, textColor: [255, 255, 255], fontStyle: 'bold', lineWidth: 0 },
      columnStyles: Object.fromEntries(head.map((_, i) => [i, { halign: opts.right?.includes(i) ? 'right' as const : 'left' as const, ...(opts.widths ? { cellWidth: opts.widths[i] } : {}) }])),
      didParseCell: (c) => {
        if (c.section === 'head' && opts.right?.includes(c.column.index)) c.cell.styles.halign = 'right';
        if (c.section === 'body' && opts.signed?.includes(c.column.index)) {
          const s = String(c.cell.raw);
          c.cell.styles.textColor = s.startsWith('+') ? POS : s.startsWith('-') ? NEG : INK;
        }
      },
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  }
  private emblem(x: number, y: number, size: number) {
    const k = size / 100;
    const poly = (pts: [number, number][], close: boolean, width: number) => {
      this.doc.setLineWidth(width * k).setDrawColor(...ACCENT);
      for (let i = 1; i < pts.length; i++) this.doc.line(x + pts[i - 1][0] * k, y + pts[i - 1][1] * k, x + pts[i][0] * k, y + pts[i][1] * k);
      if (close) this.doc.line(x + pts[pts.length - 1][0] * k, y + pts[pts.length - 1][1] * k, x + pts[0][0] * k, y + pts[0][1] * k);
    };
    this.doc.setLineCap('round');
    poly(brand.emblem.frame, true, 4.5);
    brand.emblem.glyph.forEach((g) => poly(g, false, 7));
    this.doc.setLineCap('butt');
  }
  /** Header and footer are stamped last so every page, including table overflow pages, has them. */
  finish(): jsPDF {
    const n = this.doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      this.doc.setPage(p);
      this.doc.setFillColor(...NIGHT).rect(0, 0, W, 20, 'F');
      this.emblem(X, 4.5, 11);
      this.style(10.5, [255, 255, 255], true); this.text(brand.fullName.toUpperCase(), X + 15, 11.8);
      this.style(8, [178, 178, 194]); this.text(this.title, W - X, 9.5, { align: 'right' }); this.text(this.subtitle, W - X, 14.2, { align: 'right' });
      this.doc.setDrawColor(...LINE).setLineWidth(0.2).line(X, 278, W - X, 278);
      this.style(7.2, INK, true); this.text(brand.fullName.toUpperCase(), X, 282.5);
      this.style(7, MUTED); this.text(brand.ownership, X, 286.5); this.text(brand.copyright, X, 290.5);
      this.text(`Page ${p} of ${n}`, W - X, 282.5, { align: 'right' });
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
  const period = o.range.from || o.range.to ? `${o.range.from ? fmtDay(o.range.from) : 'Start'} to ${o.range.to ? fmtDay(o.range.to) : 'today'}` : 'All recorded history';
  const r = new Report(o.title, period);

  // 1 — Executive summary
  r.style(22, INK, true); r.text('Executive summary', X, r.y + 8); r.y += 14;
  r.table(['Reporting period', 'Account(s)', 'Currency', 'Generated'], [[period, accounts.map((x) => `${x.name}${x.broker ? ` (${x.broker})` : ''}`).join(', '), currency, `${fmtDay(o.generatedOn)} · ${o.tz}`]], { widths: [50, 70, 20, 38] });
  r.tiles([['Total net P&L', money(a.realisedNet, true), signColor(a.realisedNet)], ['Win rate', fmtPct(s.winRate)], ['Profit factor', fmtNum(s.profitFactor)],
    ['Maximum drawdown', `${money(a.drawdown.amount)}${a.drawdown.pct ? ` · ${a.drawdown.pct.toFixed(2)}%` : ''}`], ['Total closed trades', String(s.total)], ['Expectancy per trade', money(s.expectancy, true), signColor(s.expectancy)]]);
  r.tiles([['Gross P&L (before costs)', money(a.realisedGross, true)], ['Trading costs', money(a.fees)], ['Opening balance', money(a.opening)], ['Closing balance', money(a.opening.plus(a.realisedNet))]], 4, 18);
  r.note('Net = gross less commission, swap and other fees. Money totals are booked on the date of each closing transaction. Win rate, profit factor and expectancy use fully closed trades, by final close date. Profit factor is shown as a dash when there are no losing trades. These are calculations from your own records and do not replace broker statements.');

  // 2 — Equity performance
  r.page(); r.heading('Equity performance');
  r.line('Equity curve', S.equitySeries(a, currency));
  r.bars('Daily net P&L (latest 45 trading days)', S.periodSeries(a.closures, 'day', currency).slice(-45));
  r.bars('Weekly net P&L (latest 26 weeks)', S.periodSeries(a.closures, 'week', currency).slice(-26));
  const months = S.periodSeries(a.closures, 'month', currency);
  if (months.length) {
    r.heading('Growth by month', 24);
    let balance = a.opening;
    const byMonth = new Map<string, D>();
    for (const c of a.closures) byMonth.set(c.day.slice(0, 7), (byMonth.get(c.day.slice(0, 7)) ?? new Dec(0)).plus(c.net));
    r.table(['Month', 'Net P&L', 'Return on opening balance', 'Closing balance'], [...byMonth].sort().map(([m, net]) => {
      const pct = balance.gt(0) ? net.div(balance).times(100) : null;
      balance = balance.plus(net);
      return [fmtDay(m), money(net, true), fmtPct(pct, 2), money(balance)];
    }), { right: [1, 2, 3], signed: [1] });
  }

  // 3 — Trade analytics
  r.heading('Trade analytics', 120);
  r.donut(s.wins, s.losses, s.breakeven);
  r.tiles([['Average winning trade', money(s.avgWin, true), signColor(s.avgWin)], ['Average losing trade', money(s.avgLoss, true), signColor(s.avgLoss)], ['Average holding time', fmtDuration(s.avgHoldMs)]]);
  for (const [label, rows] of [['Instrument', S.byInstrument(a.closed, currency)], ['Strategy', S.byStrategy(a.closed, currency)], ['Session', S.bySession(a.closed, currency)]] as const) {
    r.heading(`${label} breakdown`, 22);
    r.table([label, 'Trades and win rate', 'Net P&L'], rows.length ? rows.map((x) => [x.label, x.note, x.display]) : [['No closed trades', '—', '—']], { right: [2], signed: [2], widths: [80, 55, 43] });
  }

  // 4 — Risk analysis
  r.heading('Risk analysis', 130);
  r.line('Drawdown from peak', S.drawdownSeries(a, currency), NEG, 40);
  r.bars('Realised reward-to-risk (R multiples), number of trades', S.rDistribution(a.closed), true, 36);
  r.bars('Planned risk as % of starting balance, number of trades', S.riskDistribution(a.closed, starting), true, 36);
  const rc = S.riskConsistency(a.closed);
  r.heading('Risk consistency and exposure', 40);
  r.tiles([['Average planned risk', money(rc.average)], ['Smallest / largest', rc.min ? `${money(rc.min)} / ${money(rc.max)}` : '—'], ['Mean deviation from average', money(rc.meanDeviation)],
    ['Average planned R:R', s.avgPlannedRR ? `${fmtNum(s.avgPlannedRR)} : 1` : '—'], ['Average realised R', s.avgRealisedR ? `${fmtNum(s.avgRealisedR)}R` : '—'], ['Current open risk', money(sum(a.open.flatMap((t) => (t.openRisk ? [t.openRisk] : []))))]]);
  r.note(`Planned risk was recorded on ${rc.count} of ${s.total} closed trades. Open positions below reflect the position today, not the end of the reporting period.`);
  r.table(['Open instrument', 'Side', 'Opened', 'Open risk', 'Unrealised (manual)'], a.open.length
    ? a.open.map((t) => [t.symbol, t.direction.toUpperCase(), fmtDay(t.openDay), money(t.openRisk), money(t.unrealised, true)])
    : [['No open positions', '—', '—', '—', '—']], { right: [3, 4], signed: [4] });

  // 5 — Ledger
  r.page(); r.heading('Trade ledger');
  const raw = new Map(data.trades.map((t) => [t.id, t]));
  const ledger = trades.filter((t) => inRange(t.openDay, o.range) || t.closures.some((c) => inRange(c.day, o.range))).sort((x, y) => x.openedAt.getTime() - y.openedAt.getTime());
  r.table(['Opened', 'Closed', 'Asset', 'Side', 'Qty', 'Entry', 'Exit (avg)', 'Net P&L', 'Strategy', 'Status'], ledger.length ? ledger.map((t) => {
    const cs = data.closures.filter((c) => c.trade_id === t.id);
    const q = sum(cs.map((c) => new Dec(c.quantity)));
    const exit = q.gt(0) ? sum(cs.map((c) => new Dec(c.exit_price).times(c.quantity))).div(q).toDecimalPlaces(5).toString() : '—';
    return [fmtDay(t.openDay), t.closeDay ? fmtDay(t.closeDay) : '—', t.symbol, t.direction.toUpperCase(), fmtPlain(raw.get(t.id)!.quantity), fmtPlain(raw.get(t.id)!.entry_price), exit,
      t.status === 'open' ? '—' : money(t.net, true).replace(`${currency} `, ''), t.strategy, t.status];
  }) : [['No trades in this period', '', '', '', '', '', '', '', '', '']], { right: [4, 5, 6, 7], signed: [7], size: 7, widths: [18, 18, 19, 10, 12, 19, 19, 24, 24, 15] });
  r.note(`Net P&L in ${currency}. Exit is the quantity-weighted average of closing transactions. For a partly closed trade the figure is the amount realised so far.`);
  return r.finish();
}

export function buildTradeReport(data: Dataset, tradeId: string, tz: string): jsPDF {
  const t = data.trades.find((x) => x.id === tradeId)!;
  const a = buildTrades(data, tz).find((x) => x.id === tradeId)!;
  const account = data.accounts.find((x) => x.id === t.account_id)!;
  const money = (v: string | D | null, signed = false) => fmtMoney(v === null ? null : new Dec(v), account.currency, signed);
  const r = new Report('Individual trade report', `${a.symbol} · ${fmtDay(a.openDay)}`);
  r.style(22, INK, true); r.text(`${a.symbol}  ${t.direction.toUpperCase()}`, X, r.y + 8);
  r.style(9, MUTED); r.text(`${account.name} · ${account.currency} · ${t.status}`, X, r.y + 14); r.y += 20;
  r.tiles([['Net realised P&L', t.status === 'open' ? '—' : money(t.net_pnl, true), signColor(a.net)], ['Planned risk', money(t.planned_risk)], ['Planned R:R', a.plannedRR ? `${fmtNum(a.plannedRR)} : 1` : '—'],
    ['Gross P&L', t.status === 'open' ? '—' : money(t.gross_pnl, true)], ['Costs', money(t.total_fees)], ['Holding time', fmtDuration(a.closedAt ? a.closedAt.getTime() - a.openedAt.getTime() : null)]]);
  r.heading('Entry');
  r.table(['Field', 'Value', 'Field', 'Value'], [
    ['Opened', `${fmtDateTime(t.opened_at, t.timezone)} (${t.timezone})`, 'Strategy', a.strategy],
    ['Entry price', fmtPlain(t.entry_price), 'Setup', t.setup_type ?? '—'],
    ['Quantity', fmtPlain(t.quantity), 'Session', t.session ? SESSIONS[t.session] : '—'],
    ['Stop loss', fmtPlain(t.stop_loss), 'Timeframe', t.timeframe ?? '—'],
    ['Take profit', fmtPlain(t.take_profit), 'Plan followed', t.plan_followed ?? '—'],
    ['Remaining', fmtPlain(t.remaining_quantity), 'Emotion / confidence', `${t.emotion_before ?? '—'} / ${t.confidence ?? '—'}`],
  ], { widths: [28, 62, 34, 54] });
  if (t.entry_reason) r.paragraph('Entry justification', t.entry_reason);
  if (t.confirmation) r.paragraph('Technical confirmation', t.confirmation);
  if (t.market_conditions) r.paragraph('Market conditions', t.market_conditions);
  const closures = data.closures.filter((c) => c.trade_id === t.id).sort((x, y) => x.closed_at.localeCompare(y.closed_at));
  r.heading('Closing transactions');
  r.table(['Time', 'Qty', 'Exit', 'Gross', 'Costs', 'Net', 'Method / reason'], closures.length ? closures.map((c) => [
    fmtDateTime(c.closed_at, t.timezone), fmtPlain(c.quantity), fmtPlain(c.exit_price), money(c.gross_pnl, true), money(new Dec(c.commission).plus(c.swap).plus(c.other_fees)), money(c.net_pnl, true),
    `${CLOSE_METHODS[c.close_method]} / ${CLOSE_REASONS[c.close_reason]}`]) : [['Position is open', '', '', '', '', '', '']], { right: [1, 2, 3, 4, 5], signed: [3, 5], size: 7.5 });
  for (const c of closures) {
    if (c.reflection) r.paragraph('Post-trade reflection', c.reflection);
    if (c.lessons) r.paragraph('Lesson learned', c.lessons);
  }
  const tags = data.assignments.filter((x) => x.trade_id === t.id).map((x) => data.tags.find((g) => g.id === x.tag_id)?.label).filter(Boolean);
  if (tags.length) r.paragraph('Behaviour observations', tags.join(', '));
  for (const j of data.journal.filter((x) => x.trade_id === t.id)) r.paragraph(`Journal · ${j.title}`, j.body || '—');
  return r.finish();
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const downloadPerformanceReport = (data: Dataset, o: PerformanceOptions) => buildPerformanceReport(data, o).save(`${slug(brand.name)}-${slug(o.title)}-${o.generatedOn}.pdf`);
export function downloadTradeReport(data: Dataset, tradeId: string, tz: string) {
  const t = data.trades.find((x) => x.id === tradeId)!;
  buildTradeReport(data, tradeId, tz).save(`${slug(brand.name)}-trade-${slug(data.instruments.find((i) => i.id === t.instrument_id)?.symbol ?? '')}-${t.opened_at.slice(0, 10)}.pdf`);
}
