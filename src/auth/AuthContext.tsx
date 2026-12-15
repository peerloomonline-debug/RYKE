import { ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../data/supabase';

interface Auth {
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

  const refreshMfa = useCallback(async () => {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    setNeedsMfa(data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
  }, []);

  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      if (data.session) await refreshMfa();
      setReady(true);
    });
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
    <Ctx.Provider value={{ ready, session, recovering, needsMfa, leaving, logout, refreshMfa, finishLeaving: () => setLeaving(false), finishRecovery: () => setRecovering(false) }}>
      {children}
    </Ctx.Provider>
  );
}
