import Decimal from 'decimal.js';

/** All monetary arithmetic goes through this configured Decimal. Numbers are only produced for drawing/display. */
export const Dec = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });
export type D = Decimal;
export const ZERO: D = new Dec(0);

export function parseDec(v: string | number | null | undefined): D | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '' || !/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  return new Dec(s);
}
export const dec = (v: string | number | null | undefined): D => parseDec(v) ?? ZERO;
export const sum = (xs: D[]): D => xs.reduce((a, b) => a.plus(b), ZERO);
export const mean = (xs: D[]): D | null => (xs.length ? sum(xs).div(xs.length) : null);
/** Division that yields null rather than Infinity/NaN. */
export const ratio = (a: D, b: D): D | null => (b.isZero() ? null : a.div(b));
export const percent = (part: number | D, whole: number | D): D | null => {
  const r = ratio(new Dec(part), new Dec(whole));
  return r ? r.times(100) : null;
};

export const DASH = '—';

export function fmtMoney(v: D | null | undefined, currency: string, signed = false): string {
  if (!v) return DASH;
  let digits = 2;
  try { digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2; } catch { /* unknown code */ }
  const fixed = v.toDecimalPlaces(digits);
  const abs = fixed.abs().toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = fixed.isZero() ? '' : fixed.isNegative() ? '-' : signed ? '+' : '';
  return `${sign}${currency} ${abs}`;
}
export const fmtNum = (v: D | null | undefined, dp = 2): string => (v ? v.toFixed(dp) : DASH);
export const fmtPct = (v: D | null | undefined, dp = 1): string => (v ? `${v.toFixed(dp)}%` : DASH);
/** Trims database scale padding: "1.2500000000" -> "1.25". */
export const fmtPlain = (v: string | null | undefined): string => (v === null || v === undefined ? DASH : new Dec(v).toFixed());
