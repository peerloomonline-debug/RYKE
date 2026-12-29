import { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { About, Faq, Privacy, Risk, Support, Terms } from './pages/Legal';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { AuthScreen } from './auth/AuthScreen';
import { Farewell, Splash } from './components/Cinematic';
import { AppSkeleton, BrandLoader, PageSkeleton } from './components/Loading';
import { Layout } from './components/Layout';
import { DataProvider } from './data/store';
import { PlanProvider } from './lib/plan';
import Plans, { PricingPublic } from './pages/Pricing';
import { Locked, Paywall } from './components/Locked';
import Dashboard from './pages/Dashboard';

const OpenTrade = lazy(() => import('./pages/TradeForm'));
const CloseTrade = lazy(() => import('./pages/CloseTrade'));
const Trades = lazy(() => import('./pages/Trades'));
const TradeDetail = lazy(() => import('./pages/TradeDetail'));
const Analytics = lazy(() => import('./pages/Analytics'));
const WinRate = lazy(() => import('./pages/WinRate'));
const Psychology = lazy(() => import('./pages/Psychology'));
const Accounts = lazy(() => import('./pages/Accounts'));
const Journal = lazy(() => import('./pages/Journal'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));

function Gate() {
  const { ready, session, recovering, needsMfa, leaving, finishLeaving, logout } = useAuth();
  if (leaving) return <Farewell done={finishLeaving} />;
  if (!ready) return <BrandLoader />;
  if (!session) return <AuthScreen />;
  if (needsMfa) return <AuthScreen forced="mfa" />;
  if (recovering) return <AuthScreen forced="reset" />;
  return (
    <DataProvider key={session.user.id} userId={session.user.id}
      fallback={(error, retry) => <AppSkeleton error={error} retry={retry} extra={error ? <button className="ghost" onClick={() => void logout()}>Sign out</button> : undefined} />}>
      <PlanProvider userId={session.user.id}><Layout>
        <Suspense fallback={<PageSkeleton />}>
          <Paywall><Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/open" element={<OpenTrade />} />
            <Route path="/trades/:id/edit" element={<OpenTrade />} />
            <Route path="/close" element={<CloseTrade />} />
            <Route path="/trades" element={<Trades />} />
            <Route path="/trades/:id" element={<TradeDetail />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/win-rate" element={<WinRate />} />
            <Route path="/psychology" element={<Locked feature="psychology"><Psychology /></Locked>} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/reports" element={<Locked feature="reports"><Reports /></Locked>} />
            <Route path="/plans" element={<Plans />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes></Paywall>
        </Suspense>
      </Layout></PlanProvider>
    </DataProvider>
  );
}

const seen = () => { try { return sessionStorage.getItem('ryke:intro') === '1'; } catch { return false; } };

export default function App() {
  // Dev-only visual preview of the logout scene (stripped from production builds).
  const [intro, setIntro] = useState(!seen());
  const done = () => { try { sessionStorage.setItem('ryke:intro', '1'); } catch { /* ignore */ } setIntro(false); };
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'farewell') return <Farewell done={() => undefined} />;
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/about" element={<About />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/risk" element={<Risk />} />
          <Route path="/pricing" element={<PricingPublic />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/support" element={<Support />} />
          <Route path="*" element={intro ? <Splash done={done} /> : <Gate />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
