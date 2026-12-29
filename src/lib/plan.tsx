import { ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../data/supabase';
import { BILLING_ENFORCED, FEATURE_LABEL, FEATURE_PLAN, Feature, Plan, planById, planHas, PLANS } from '../config/plans';

interface Row { plan: string; billing_interval: string; status: string; current_period_end: string | null }
interface Ctx {
  loading: boolean; enforced: boolean; plan: Plan | undefined; interval: string | null; renews: string | null;
  can: (f: Feature) => boolean; accountLimit: number | null;
  /** The plan the person has actually paid for (undefined when none), regardless of whether locks are enforced. */
  subscribed: Plan | undefined; refresh: () => Promise<void>;
}
const C = createContext<Ctx>({ loading: true, enforced: BILLING_ENFORCED, plan: undefined, interval: null, renews: null, can: () => false, accountLimit: 0, subscribed: undefined, refresh: async () => {} });
export const usePlan = () => useContext(C);

/** Display-only entitlements. The server enforces the account limit itself (database trigger); never trust this alone. */
export function PlanProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [row, setRow] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    // Confirm any checkout that was started but not finished (closed tab, slow bank page); no webhook is needed.
    const { count } = await supabase.from('pending_checkouts').select('reference', { count: 'exact', head: true }).eq('user_id', userId);
    if (count) await supabase.functions.invoke('payments', { body: { action: 'sync' } }).catch(() => undefined);
    const { data } = await supabase.from('subscriptions').select('plan,billing_interval,status,current_period_end').eq('user_id', userId).maybeSingle();
    setRow((data as Row | null) ?? null); setLoading(false);
  }, [userId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const valid = row && ['active', 'trialing'].includes(row.status) && (!row.current_period_end || new Date(row.current_period_end) > new Date());
  const real = valid ? planById(row.plan as Plan['id']) : undefined;
  // While billing is not enforced everyone has full access.
  const plan = BILLING_ENFORCED ? real : PLANS[PLANS.length - 1];
  const value: Ctx = {
    loading: BILLING_ENFORCED && loading, enforced: BILLING_ENFORCED, plan, interval: valid ? row.billing_interval : null, renews: valid ? row.current_period_end : null,
    can: (f) => planHas(plan, f), accountLimit: plan ? plan.accounts : 0, subscribed: real, refresh,
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}
export const lockedText = (f: Feature) => `${FEATURE_LABEL[f]} is included in the ${planById(FEATURE_PLAN[f])?.name} plan and above.`;
