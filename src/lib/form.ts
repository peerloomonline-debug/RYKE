import { ChangeEvent, useState } from 'react';
import { friendly } from '../data/supabase';

export function useForm<T extends Record<string, string>>(initial: T | (() => T)) {
  const [values, setValues] = useState<T>(initial);
  const set = (k: keyof T, v: string) => setValues((p) => ({ ...p, [k]: v }));
  const bind = (k: keyof T) => ({ value: values[k], onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(k, e.target.value) });
  return { values, set, setValues, bind };
}
/** Wraps a write: busy flag (prevents double submission) plus a safe error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(fn: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError('');
    try { await fn(); return true; } catch (e) { setError(friendly(e)); return false; } finally { setBusy(false); }
  }
  return { busy, error, setError, act };
}
export const orNull = (s: string) => (s.trim() ? s.trim() : null);
export const yesNo = (s: string) => (s === '' ? null : s === 'yes');
export const fromBool = (b: boolean | null | undefined) => (b === null || b === undefined ? '' : b ? 'yes' : 'no');
