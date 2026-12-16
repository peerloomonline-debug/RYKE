import { useEffect, useRef } from 'react';
import { supabase } from '../data/supabase';
import { useStore } from '../data/store';

export interface BrokerResult { ok: boolean; error?: string; imported?: number; failed?: number; skipped?: number; broker?: string | null; pending?: boolean; network?: boolean }

/** The investor password is sent once over TLS to the broker function and is never kept in state, storage or the database. */
export async function brokerCall(action: 'connect' | 'sync' | 'disconnect', accountId: string, extra: Record<string, string> = {}): Promise<BrokerResult> {
  const { data, error } = await supabase.functions.invoke('broker', { body: { action, account_id: accountId, ...extra } });
  if (error) return { ok: false, network: true, error: 'Could not reach the broker service. Please try again.' };
  return data as BrokerResult;
}

/** While the app is open and visible, reads each connected broker account every minute. */
export function useBrokerSync(intervalMs = 60_000) {
  const { data, reload } = useStore();
  const ids = data.brokers.filter((b) => b.status !== 'error').map((b) => b.account_id).join(',');
  const every = data.brokers.some((b) => b.status === 'pending') ? 8_000 : intervalMs;
  const busy = useRef(false);
  useEffect(() => {
    if (!ids) return;
    const tick = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try {
        for (const id of ids.split(',')) await brokerCall('sync', id);
        await reload();
      } finally { busy.current = false; }
    };
    void tick();
    const t = setInterval(() => void tick(), every);
    const vis = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [ids, every, reload]);
}
