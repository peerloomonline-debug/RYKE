/** Time-zone helpers built on Intl; no date library needed. */
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    fmtCache.set(tz, f);
  }
  return f;
}
export function isValidTimeZone(tz: string): boolean {
  try { partsFmt(tz); return true; } catch { return false; }
}
export function zonedParts(d: Date, tz: string) {
  const p: Record<string, string> = {};
  for (const part of partsFmt(tz).formatToParts(d)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, seconds: Number(p.second) };
}
function offsetMs(instant: number, tz: string): number {
  const p = zonedParts(new Date(instant), tz);
  const wall = Date.parse(`${p.date}T${p.time}:00Z`) + p.seconds * 1000;
  return wall - Math.floor(instant / 1000) * 1000;
}
/** Converts a wall-clock date and time in `tz` to the UTC instant. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const wall = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  if (Number.isNaN(wall)) throw new Error('Invalid date or time');
  let guess = wall - offsetMs(wall, tz);
  guess = wall - offsetMs(guess, tz);
  return new Date(guess);
}
export const dayKey = (d: Date, tz: string) => zonedParts(d, tz).date;
export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Monday … 6 = Sunday */
export const weekdayIndex = (key: string) => (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;
export const weekStart = (key: string) => addDays(key, -weekdayIndex(key));
export type Period = 'day' | 'week' | 'month' | 'year';
export function periodKey(key: string, p: Period): string {
  if (p === 'day') return key;
  if (p === 'week') return weekStart(key);
  return p === 'month' ? key.slice(0, 7) : key.slice(0, 4);
}
export function fmtDateTime(iso: string | Date, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}
export function fmtDay(key: string): string {
  const [y, m, d] = key.split('-');
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
  return d ? `${d} ${month} ${y}` : `${month} ${y}`;
}
export function fmtDuration(ms: number | null): string {
  if (ms === null) return '—';
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h ${min % 60}m`;
  return `${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
}
export interface DateRange { from: string | null; to: string | null }
export type RangePreset = 'all' | 'today' | 'week' | 'month' | 'last30' | 'year' | 'custom';
export function presetRange(p: RangePreset, today: string): DateRange {
  switch (p) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: weekStart(today), to: today };
    case 'month': return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'last30': return { from: addDays(today, -29), to: today };
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default: return { from: null, to: null };
  }
}
export const inRange = (key: string, r: DateRange) => (!r.from || key >= r.from) && (!r.to || key <= r.to);
