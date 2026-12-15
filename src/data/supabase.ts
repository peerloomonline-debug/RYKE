import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
export const supabase = createClient(url || 'http://localhost:54321', key || 'missing', {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Turns database/auth errors into messages that are useful but reveal no internals. */
export function friendly(error: unknown): string {
  const e = error as { code?: string; message?: string; status?: number } | null;
  const code = e?.code ?? '';
  if (code === '23505') return 'That name already exists.';
  if (code === '23503') return 'This record is linked to other records, so it cannot be changed or removed.';
  if (code === '23514') return e?.message?.includes('violates') ? 'One of the values is outside the permitted range. Check stop loss, take profit and sizes.' : e?.message ?? 'Invalid value.';
  if (code === '42501' || code === 'PGRST301') return 'You do not have permission to do that. Try signing in again.';
  if (e?.status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (code.startsWith('PGRST') || /^\d{5}$|^\d{2}[A-Z0-9]{3}$/.test(code)) return 'The request could not be completed. Please try again.';
  if (e?.message?.toLowerCase().includes('fetch')) return 'Could not reach the server. Check your connection.';
  return e?.message ?? 'Something went wrong.';
}
export async function run<T>(q: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw error;
  return data;
}
