import { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { AuthScreen } from './auth/AuthScreen';
import { Farewell, Splash } from './components/Cinematic';
import { Emblem } from './components/Brand';
import { Layout } from './components/Layout';
import { DataProvider } from './data/store';
import Dashboard from './pages/Dashboard';

const OpenTrade = lazy(() => import('./pages/TradeForm'));
const CloseTrade = lazy(() => import('./pages/CloseTrade'));
const Trades = lazy(() => import('./pages/Trades'));
const TradeDetail = lazy(() => import('./pages/TradeDetail'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Psychology = lazy(() => import('./pages/Psychology'));
const Accounts = lazy(() => import('./pages/Accounts'));
const Journal = lazy(() => import('./pages/Journal'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));

const Loading = ({ error, retry }: { error?: string | null; retry?: () => void }) => (
  <div className="loading" role="status">
    <Emblem size={52} />
    <p>{error ?? 'Loading…'}</p>
    {error && <button className="primary" onClick={retry}>Try again</button>}
  </div>
);

function Gate() {
  const { ready, session, recovering, needsMfa, leaving, finishLeaving, logout } = useAuth();
  if (leaving) return <Farewell done={finishLeaving} />;
  if (!ready) return <Loading />;
  if (!session) return <AuthScreen />;
  if (needsMfa) return <AuthScreen forced="mfa" />;
  if (recovering) return <AuthScreen forced="reset" />;
  return (
    <DataProvider key={session.user.id} userId={session.user.id}
      fallback={(error, retry) => <><Loading error={error} retry={retry} />{error && <button className="ghost center" onClick={() => void logout()}>Sign out</button>}</>}>
      <Layout>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/open" element={<OpenTrade />} />
            <Route path="/trades/:id/edit" element={<OpenTrade />} />
            <Route path="/close" element={<CloseTrade />} />
            <Route path="/trades" element={<Trades />} />
            <Route path="/trades/:id" element={<TradeDetail />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/psychology" element={<Psychology />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </DataProvider>
  );
}

const seen = () => { try { return sessionStorage.getItem('ryke:intro') === '1'; } catch { return false; } };

export default function App() {
  const [intro, setIntro] = useState(!seen());
  const done = () => { try { sessionStorage.setItem('ryke:intro', '1'); } catch { /* ignore */ } setIntro(false); };
  return (
    <BrowserRouter>
      <AuthProvider>
        {intro ? <Splash done={done} /> : <Gate />}
      </AuthProvider>
    </BrowserRouter>
  );
}
