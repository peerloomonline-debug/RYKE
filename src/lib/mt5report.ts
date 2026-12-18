/**
 * Reads the account history report exported from the MetaTrader 5 terminal (HTML, or the same table saved as CSV) and turns
 * each closed position into a RYKE trade draft. Pure functions: no network, no DOM, so it can be tested without a browser.
 * Money stays as plain decimal strings; nothing is rounded through floating point.
 */
import { Dec } from './finance/money';
import { cleanSymbol, type ClosureDraft, type TradeDraft } from '../../supabase/functions/broker/mt5';

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_POSITIONS = 20_000;

export interface ReportTrade extends TradeDraft { symbol: string }
export interface ParsedReport {
  trades: ReportTrade[];
  rejected: { position: string; why: string }[];
  /** Net result of every accepted position (profit + commission + swap), so the user can compare it with their statement. */
  net: string;
  firstClose: string | null;
  lastClose: string | null;
}

/** Decode the file bytes. MT5 saves its HTML report as UTF-16 with a byte-order mark; CSV exports are usually UTF-8. */
export function decodeReport(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes.length >= 4 && bytes[1] === 0 && bytes[3] === 0 && bytes[0] !== 0) return new TextDecoder('utf-16le').decode(bytes); // BOM-less UTF-16
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const clean = (s: string) => s
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]*>/g, '')
  .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
  .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
  .replace(/[\u00a0\u2007\u202f\s]+/g, ' ')
  .trim();

/** Every table row of an HTML document as an array of cell texts. */
export function htmlRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/tr>|<\/table>|$)/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/t[dh]>|<\/tr>|$)/gi)].flatMap((c) => {
      const span = /colspan\s*=\s*["']?(\d+)/i.exec(c[1]);
      const text = clean(c[2]);
      return Array.from({ length: Math.min(Number(span?.[1] ?? 1), 40) }, (_, i) => (i === 0 ? text : ''));
    });
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}

/** Minimal CSV reader (quotes, doubled quotes, comma / semicolon / tab separators). */
export function csvRows(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/** "1 234.56", "1,234.56", "1.234,56" and "12,5" all become plain decimal text; anything else is null. */
export function plainNumber(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  let s = raw.replace(/[\s\u00a0]/g, '');
  if (!s || s === '-') return null;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return new Dec(s).toFixed();
}

/** "2026.12.01 09:30:15", "2026-12-01 09:30" or "2026/12/01" in the server's clock, shifted by the chosen offset into UTC. */
export function parseTime(raw: string | undefined, offsetHours: number): string | null {
  const m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec((raw ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi, s) - Math.round(offsetHours * 3_600_000);
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

interface Cols { time: number[]; price: number[]; position: number; symbol: number; type: number; volume: number; sl: number; tp: number; commission: number; swap: number; profit: number }

/** Finds the header of the closed-positions table by its column names, so column order and extra columns do not matter. */
function findHeader(rows: string[][]): { at: number; cols: Cols } | null {
  for (let i = 0; i < rows.length; i++) {
    const h = rows[i].map(norm);
    const idx = (name: string) => h.indexOf(name);
    const all = (name: string) => h.flatMap((x, j) => (x === name ? [j] : []));
    const cols: Cols = {
      time: all('time'), price: all('price'), position: idx('position'), symbol: idx('symbol'), type: idx('type'), volume: idx('volume'),
      sl: idx('sl'), tp: idx('tp'), commission: idx('commission'), swap: idx('swap'), profit: idx('profit'),
    };
    if (cols.position >= 0 && cols.symbol >= 0 && cols.type >= 0 && cols.volume >= 0 && cols.time.length >= 2 && cols.price.length >= 2 && cols.profit >= 0 && !h.includes('marketprice')) return { at: i, cols };
  }
  return null;
}

export function parseReportRows(rows: string[][], offsetHours = 0, strictWidth = false): ParsedReport {
  const head = findHeader(rows);
  if (!head) throw new Error('No closed positions table was found in this file. Export the account history report from MetaTrader 5 as HTML (see the steps above) and try again.');
  const { cols: c } = head;
  const trades: ReportTrade[] = [];
  const rejected: ParsedReport['rejected'] = [];
  const seen = new Set<string>();
  let net = new Dec(0), first: string | null = null, last: string | null = null;

  for (const r of rows.slice(head.at + 1)) {
    const id = (r[c.position] ?? '').trim();
    if (!/^\d+$/.test(id)) continue; // section titles, totals and blank spacer rows
    if (strictWidth && r.length !== rows[head.at].length) { rejected.push({ position: id, why: 'unexpected number of columns' }); continue; }
    if (seen.has(id)) { rejected.push({ position: id, why: 'listed twice in the file' }); continue; }
    seen.add(id);
    const sym = cleanSymbol((r[c.symbol] ?? '').trim());
    const type = (r[c.type] ?? '').trim().toLowerCase();
    const openedAt = parseTime(r[c.time[0]], offsetHours), closedAt = parseTime(r[c.time[1]], offsetHours);
    const qty = plainNumber(r[c.volume]), entry = plainNumber(r[c.price[0]]), exit = plainNumber(r[c.price[1]]);
    const profit = plainNumber(r[c.profit]), commission = plainNumber(r[c.commission]) ?? '0', swap = plainNumber(r[c.swap]) ?? '0';
    const bad = (why: string) => { rejected.push({ position: id, why }); };
    if (!sym) { bad('no symbol'); continue; }
    if (type !== 'buy' && type !== 'sell') { bad(`type "${type}" is not a buy or a sell`); continue; }
    if (!openedAt || !closedAt) { bad('unreadable open or close time'); continue; }
    if (closedAt < openedAt) { bad('closed before it opened'); continue; }
    if (!qty || !new Dec(qty).gt(0)) { bad('no volume'); continue; }
    if (!entry || !new Dec(entry).gt(0) || !exit || !new Dec(exit).gt(0)) { bad('missing open or close price'); continue; }
    if (profit === null) { bad('no profit figure'); continue; }

    const dir: 'buy' | 'sell' = type;
    const side = (raw: string | undefined, profitSide: boolean) => {
      const v = plainNumber(raw);
      if (!v || !new Dec(v).gt(0)) return null;
      const d = new Dec(v), e = new Dec(entry);
      const ok = profitSide ? (dir === 'buy' ? d.gt(e) : d.lt(e)) : (dir === 'buy' ? d.lt(e) : d.gt(e));
      return ok ? d.toFixed() : null; // the database rejects a stop on the wrong side of the entry
    };
    const stop = side(r[c.sl], false), target = side(r[c.tp], true);

    // MetaTrader prints charges as negative numbers. RYKE stores them as positive costs, and a credit as a negative swap.
    let cost = new Dec(commission).neg(), swapCost = new Dec(swap).neg();
    if (cost.isNeg()) { swapCost = swapCost.plus(cost); cost = new Dec(0); }
    const x = new Dec(exit);
    const closure: ClosureDraft = {
      externalId: `report-${id}`, quantity: qty, exitPrice: exit, closedAt, gross: new Dec(profit).toFixed(), commission: cost.toFixed(), swap: swapCost.toFixed(),
      method: stop && x.eq(stop) ? 'stop_loss' : target && x.eq(target) ? 'take_profit' : 'manual',
    };
    net = net.plus(profit).plus(commission).plus(swap);
    if (!first || closedAt < first) first = closedAt;
    if (!last || closedAt > last) last = closedAt;
    trades.push({ externalId: id, symbol: sym, direction: dir, orderType: 'market', status: 'open', openedAt, entry, quantity: qty, stop, target, unrealised: null, closures: [closure] });
    if (trades.length > MAX_POSITIONS) throw new Error(`This file has more than ${MAX_POSITIONS} positions. Export a shorter period.`);
  }
  if (!trades.length && !rejected.length) throw new Error('The positions table in this file is empty.');
  return { trades, rejected, net: net.toFixed(), firstClose: first, lastClose: last };
}

/** Entry point for the page: raw bytes of the chosen file in, parsed report out. */
export function parseReportFile(bytes: Uint8Array, offsetHours = 0): ParsedReport {
  if (bytes.length > MAX_FILE_BYTES) throw new Error('This file is larger than 8 MB. Export a shorter period.');
  const text = decodeReport(bytes);
  if (!/<table\b/i.test(text)) return parseReportRows(csvRows(text), offsetHours);
  // MetaTrader pads its tables with spanning and hidden cells. Read the table as laid out first; if that finds nothing, read
  // only the cells that hold text, and then insist that every row has exactly as many cells as the header so nothing shifts.
  let layout: ParsedReport | null = null, layoutError: Error | null = null;
  try { layout = parseReportRows(htmlRows(text), offsetHours); } catch (e) { layoutError = e as Error; }
  if (layout?.trades.length) return layout;
  try {
    const compact = parseReportRows(htmlRows(text).map((r) => r.filter(Boolean)), offsetHours, true);
    if (compact.trades.length) return compact;
  } catch { /* report the first reading's problem */ }
  if (layout) return layout;
  throw layoutError ?? new Error('This file could not be read.');
}
