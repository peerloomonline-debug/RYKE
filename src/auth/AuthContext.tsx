import { ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { EmailOtpType, Session } from '@supabase/supabase-js';
import { supabase } from '../data/supabase';

export interface Flash { kind: 'info' | 'error'; text: string }
interface Auth {
  flash: Flash | null; clearFlash: () => void;
  ready: boolean; session: Session | null; recovering: boolean; needsMfa: boolean; leaving: boolean;
  logout: () => Promise<void>; finishLeaving: () => void; finishRecovery: () => void; refreshMfa: () => Promise<void>;
}
const Ctx = createContext<Auth | null>(null);
export const useAuth = () => useContext(Ctx)!;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [needsMfa, setNeedsMfa] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);

  const refreshMfa = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setNeedsMfa(data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
  }, []);

  useEffect(() => {
    /** Handles links from our custom emails (?token_hash=…&type=…) and error redirects (#error_description=…). */
    async function handleLink() {
      const q = new URLSearchParams(window.location.search), hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const tokenHash = q.get('token_hash'), type = q.get('type') as EmailOtpType | null;
      const hashError = hash.get('error_description') ?? q.get('error_description');
      if (tokenHash || hashError || q.has('code')) window.history.replaceState({}, '', window.location.pathname);
      if (hashError) { setFlash({ kind: 'error', text: 'That email link is invalid or has expired. Request a new one and try again.' }); return; }
      if (!tokenHash || !type) return;
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) setFlash({ kind: 'error', text: 'That email link is invalid or has expired. Request a new one and try again.' });
      else if (type === 'recovery') setRecovering(true);
      else if (type === 'email_change') setFlash({ kind: 'info', text: 'Your email address was updated.' });
      else setFlash({ kind: 'info', text: 'Email confirmed. Welcome to RYKE.' });
    }
    void handleLink().finally(() => supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await refreshMfa();
      setReady(true);
    }));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Deferred: calling back into auth inside this callback can deadlock the client.
      setTimeout(() => { if (s) void refreshMfa(); else setNeedsMfa(false); }, 0);
    });
    return () => data.subscription.unsubscribe();
  }, [refreshMfa]);

  /** Protected screens unmount immediately; session invalidation does not wait for the animation. */
  const logout = useCallback(async () => {
    setLeaving(true);
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
  }, []);

  return (
    <Ctx.Provider value={{ flash, clearFlash: () => setFlash(null), ready, session, recovering, needsMfa, leaving, logout, refreshMfa, finishLeaving: () => setLeaving(false), finishRecovery: () => setRecovering(false) }}>
      {children}
    </Ctx.Provider>
  );
}
