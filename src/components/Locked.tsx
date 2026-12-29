import { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { FEATURE_LABEL, FEATURE_PLAN, Feature, planById } from '../config/plans';
import { usePlan } from '../lib/plan';
import { Card, Empty } from './ui';

/** Replaces a page the current plan does not include. */
export function Locked({ feature, children }: { feature: Feature; children: ReactNode }) {
  const { can, loading } = usePlan();
  if (loading) return null;
  if (can(feature)) return <>{children}</>;
  const need = planById(FEATURE_PLAN[feature])?.name;
  return <Card><Empty title={`${FEATURE_LABEL[feature]} needs the ${need} plan`}>It is included in {need} and above. <Link to="/plans">See plans</Link></Empty></Card>;
}

/** Without an active plan only Plans and Settings (sign out, delete account) are reachable. */
export function Paywall({ children }: { children: ReactNode }) {
  const { enforced, loading, subscribed } = usePlan();
  const { pathname } = useLocation();
  if (enforced && loading) return null;
  if (enforced && !subscribed && pathname !== '/plans' && pathname !== '/settings') return <Navigate to="/plans" replace />;
  return <>{children}</>;
}
