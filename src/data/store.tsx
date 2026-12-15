import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadDataset } from './load';
import { friendly } from './supabase';
import { Account, Dataset } from './types';
import { ATrade, analyse, buildTrades } from '../lib/finance/metrics';
import { Dec, sum } from '../lib/finance/money';
import { DateRange, RangePreset, dayKey, presetRange } from '../lib/time';

export interface Filters { accountId: string; currency: string; preset: RangePreset; from: string; to: string }
interface Store {
  data: Dataset; reload: () => Promise<void>; tz: string; today: string;
  trades: ATrade[]; filters: Filters; setFilters: (f: Partial<Filters>) => void;
  currencies: string[]; currency: string; accounts: Account[]; scoped: ATrade[]; range: DateRange;
  analysis: ReturnType<typeof analyse>;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function DataProvider({ userId, children, fallback }: { userId: string; children: ReactNode; fallback: (error: string | null, retry: () => void) => ReactNode }) {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, set] = useState<Filters>({ accountId: 'all', currency: '', preset: 'all', from: '', to: '' });
  const reload = useCallback(async () => {
    try { setData(await loadDataset(userId)); setError(null); } catch (e) { setError(friendly(e)); }
  }, [userId]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { if (data) document.documentElement.dataset.theme = data.prefs.theme; try { localStorage.setItem('ryke:theme', document.documentElement.dataset.theme ?? 'dark'); } catch { /* ignore */ } }, [data]);

  const tz = data?.profile.timezone || 'UTC';
  const trades = useMemo(() => (data ? buildTrades(data, tz) : []), [data, tz]);
  const value = useMemo<Store | null>(() => {
    if (!data) return null;
    const today = dayKey(new Date(), tz);
    const currencies = [...new Set(data.accounts.map((a) => a.currency))].sort();
    const chosen = data.accounts.find((a) => a.id === filters.accountId);
    // Amounts in different currencies are never added together.
    const currency = chosen?.currency ?? (currencies.includes(filters.currency) ? filters.currency : currencies[0] ?? 'USD');
    const accounts = chosen ? [chosen] : data.accounts.filter((a) => a.currency === currency);
    const ids = new Set(accounts.map((a) => a.id));
    const scoped = trades.filter((t) => ids.has(t.accountId));
    const range = filters.preset === 'custom' ? { from: filters.from || null, to: filters.to || null } : presetRange(filters.preset, today);
    const opening = sum(accounts.map((a) => new Dec(a.starting_balance)));
    return {
      data, reload, tz, today, trades, filters, setFilters: (f) => set((p) => ({ ...p, ...f })), currencies, currency, accounts, scoped, range,
      analysis: analyse({ trades: scoped, opening, range }),
    };
  }, [data, filters, trades, tz, reload]);

  return value ? <Ctx.Provider value={value}>{children}</Ctx.Provider> : <>{fallback(error, () => void reload())}</>;
}
