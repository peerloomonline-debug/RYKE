/** Round axis steps (1, 2, 2.5, 5 × 10ⁿ) so gridlines are honest and readable. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) { const pad = Math.abs(min) || 1; min -= pad / 2; max += pad / 2; }
  const raw = (max - min) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step - step / 1e6; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}
export const compact = (v: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
