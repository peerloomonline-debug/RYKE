import { FormEvent, useState } from 'react';
import { brand } from '../config/brand';
import { configured, friendly, supabase } from '../data/supabase';
import { Emblem, Legal } from '../components/Brand';
import { Alert, Field } from '../components/ui';
import { useAuth } from './AuthContext';

export const passwordProblem = (p: string) =>
  p.length < 10 ? 'Use at least 10 characters.' : !/[a-z]/i.test(p) || !/\d/.test(p) ? 'Include both letters and numbers.' : null;

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'mfa';

export function AuthScreen({ forced }: { forced?: 'reset' | 'mfa' }) {
  const { finishRecovery, refreshMfa, logout, flash, clearFlash } = useAuth();
  const [chosen, setMode] = useState<Mode>('login');
  const mode = forced ?? chosen;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function resend() {
    const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: window.location.origin } });
    if (error) setError(friendly(error)); else { setError(''); setNotice('Verification email sent. Check your inbox (and spam).'); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    clearFlash(); setError(''); setNotice('');
    if (mode === 'register' || mode === 'reset') { const p = passwordProblem(password); if (p) return setError(p); }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: window.location.origin, data: { display_name: name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } },
        });
        if (error) throw error;
        if (!data.session) { setNotice('Almost there: we sent a verification link to your email. Open it, then sign in.'); setMode('login'); setPassword(''); }
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
        if (error) throw error;
        setNotice('If that address has an account, a reset link is on its way.');
      } else if (mode === 'reset') {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        finishRecovery();
      } else {
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;
        const res = await supabase.auth.mfa.challengeAndVerify({ factorId: data.totp[0].id, code: code.trim() });
        if (res.error) throw res.error;
        await refreshMfa();
      }
    } catch (err) {
      setError(friendly(err));
    } finally { setBusy(false); }
  }

  const titles: Record<Mode, string> = { login: 'Sign in', register: 'Create your account', forgot: 'Recover your password', reset: 'Set a new password', mfa: 'Two-step verification' };
  return (
    <div className="auth">
      <div className="ambient" />
      <aside>
        <Emblem size={76} depth={6} />
        <h1>{brand.name}</h1>
        <p>{brand.slogan}</p>
        <Legal />
      </aside>
      <form onSubmit={submit} noValidate>
        <h2>{titles[mode]}</h2>
        {!configured && <Alert>Supabase is not configured. Copy .env.example to .env and restart.</Alert>}
        {flash && <Alert kind={flash.kind}>{flash.text}</Alert>}
        <Alert>{error}</Alert>
        <Alert kind="info">{notice}</Alert>
        {/not confirmed/i.test(error) && <button type="button" className="ghost" disabled={busy || !email} onClick={() => void resend()}>Resend verification email</button>}
        {mode === 'register' && <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} /></Field>}
        {['login', 'register', 'forgot'].includes(mode) && <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>}
        {['login', 'register', 'reset'].includes(mode) && (
          <Field label={mode === 'reset' ? 'New password' : 'Password'} hint={mode === 'login' ? undefined : 'At least 10 characters with letters and numbers.'}>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </Field>
        )}
        {mode === 'mfa' && <Field label="6-digit code from your authenticator"><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
        <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Please wait…' : { login: 'Sign in', register: 'Register', forgot: 'Send reset link', reset: 'Save password', mfa: 'Verify' }[mode]}</button>
        <div className="auth-links">
          {mode === 'login' && <><button type="button" onClick={() => { setMode('register'); setError(''); }}>Create an account</button><button type="button" onClick={() => { setMode('forgot'); setError(''); }}>Forgot password?</button></>}
          {(mode === 'register' || mode === 'forgot') && <button type="button" onClick={() => { setMode('login'); setError(''); }}>Back to sign in</button>}
          {forced && <button type="button" onClick={() => { finishRecovery(); void logout(); }}>Cancel and sign out</button>}
        </div>
      </form>
    </div>
  );
}
