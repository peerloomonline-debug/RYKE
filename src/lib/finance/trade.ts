import { D, Dec, parseDec, ratio } from './money';

export type Direction = 'buy' | 'sell';
export interface InstrumentSpec {
  contract_size: string | null; quote_currency: string | null;
  tick_size: string | null; tick_value: string | null; tick_value_currency: string | null;
}

export function validatePosition(i: { direction: Direction; entry: string; quantity: string; stop?: string; target?: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  const entry = parseDec(i.entry), qty = parseDec(i.quantity);
  if (!entry || entry.lte(0)) errors.entry = `Entry price must be a number greater than zero${/,/.test(i.entry) ? ' (type it without commas, using a dot for decimals)' : ''}.`;
  if (!qty || qty.lte(0)) errors.quantity = 'Lot size / quantity must be greater than zero.';
  for (const [key, raw, label] of [['stop', i.stop, 'Stop loss'], ['target', i.target, 'Take profit']] as const) {
    if (!raw?.trim()) continue;
    const v = parseDec(raw);
    if (!v || v.lte(0)) { errors[key] = `${label} must be a number greater than zero${/,/.test(raw) ? ' (type it without commas, using a dot for decimals)' : ''}.`; continue; }
    if (!entry) continue;
    const mustBeBelow = (key === 'stop') === (i.direction === 'buy');
    if (mustBeBelow ? v.gte(entry) : v.lte(entry)) {
      errors[key] = `For a ${i.direction.toUpperCase()} position, ${label.toLowerCase()} must be ${mustBeBelow ? 'below' : 'above'} the entry price.`;
    }
  }
  return errors;
}

export interface TradePlan {
  stopDistance: D | null; targetDistance: D | null; rewardRisk: D | null;
  risk: D | null; reward: D | null;
  exposure: D | null; exposureCurrency: string | null;
  notes: string[];
}

/** Never guesses a pip value or contract size: money figures need an explicit, currency-matched specification. */
export function planTrade(i: { entry: string; quantity: string; stop?: string; target?: string; spec: InstrumentSpec | null; accountCurrency: string }): TradePlan {
  const entry = parseDec(i.entry), qty = parseDec(i.quantity), stop = parseDec(i.stop), target = parseDec(i.target);
  const stopDistance = entry && stop ? entry.minus(stop).abs() : null;
  const targetDistance = entry && target ? target.minus(entry).abs() : null;
  const rewardRisk = stopDistance && targetDistance ? ratio(targetDistance, stopDistance) : null;
  const s = i.spec;
  const tickSize = parseDec(s?.tick_size), tickValue = parseDec(s?.tick_value), contract = parseDec(s?.contract_size);
  let perUnitMove: D | null = null; // account-currency value of a 1.0 price move for the whole position
  if (qty && tickSize?.gt(0) && tickValue && s?.tick_value_currency === i.accountCurrency) perUnitMove = tickValue.div(tickSize).times(qty);
  else if (qty && contract && s?.quote_currency === i.accountCurrency) perUnitMove = contract.times(qty);
  const notes: string[] = [];
  if (!perUnitMove) notes.push(`Money risk not calculated: this instrument needs a tick value in ${i.accountCurrency}, or a contract size quoted in ${i.accountCurrency}.`);
  if (!contract || !s?.quote_currency) notes.push('Exposure not calculated: set the contract size and quote currency.');
  const money = (dist: D | null) => (dist && perUnitMove ? dist.times(perUnitMove).toDecimalPlaces(4) : null);
  return {
    stopDistance, targetDistance, rewardRisk,
    risk: money(stopDistance), reward: money(targetDistance),
    exposure: entry && qty && contract && s?.quote_currency ? entry.times(contract).times(qty) : null,
    exposureCurrency: s?.quote_currency ?? null,
    notes,
  };
}

/**
 * Net = Gross − Commission − Swap − Other fees. In "net" mode the typed amount already includes costs,
 * so gross is derived by adding them back; they are never subtracted twice.
 */
export function closureAmounts(i: { mode: 'gross' | 'net'; amount: string; commission?: string; swap?: string; other?: string }) {
  const amount = parseDec(i.amount);
  const commission = parseDec(i.commission) ?? new Dec(0), swap = parseDec(i.swap) ?? new Dec(0), other = parseDec(i.other) ?? new Dec(0);
  if (!amount) return null;
  const fees = commission.plus(swap).plus(other);
  const gross = (i.mode === 'gross' ? amount : amount.plus(fees)).toDecimalPlaces(4);
  return { gross, commission, swap, other, fees, net: gross.minus(fees) };
}
