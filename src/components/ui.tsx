import { ReactNode, useEffect, useRef } from 'react';
import { D } from '../lib/finance/money';

export function Card({ title, aside, children, className = '' }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || aside) && <header><h2>{title}</h2>{aside}</header>}
      {children}
    </section>
  );
}
export const tone = (v: D | null | undefined) => (!v || v.isZero() ? '' : v.gt(0) ? 'pos' : 'neg');
export function Stat({ label, value, hint, cls = '', children }: { label: string; value: ReactNode; hint?: ReactNode; cls?: string; children?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <strong className={cls}>{value}</strong>
      {hint && <small>{hint}</small>}
      {children}
    </div>
  );
}
export function Field({ label, error, hint, children, wide }: { label: string; error?: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`field ${wide ? 'wide' : ''} ${error ? 'invalid' : ''}`}>
      <span>{label}</span>
      {children}
      {error ? <em role="alert">{error}</em> : hint ? <small>{hint}</small> : null}
    </label>
  );
}
export function Options({ items, blank }: { items: Record<string, string> | string[]; blank?: string }) {
  const entries = Array.isArray(items) ? items.map((v) => [v, v[0].toUpperCase() + v.slice(1)]) : Object.entries(items);
  return (
    <>
      {blank !== undefined && <option value="">{blank}</option>}
      {entries.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
export const Alert = ({ children, kind = 'error' }: { children: ReactNode; kind?: 'error' | 'warn' | 'info' }) =>
  children ? <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div> : null;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} aria-label={title}>
      <header><h2>{title}</h2><button type="button" className="ghost" onClick={onClose} aria-label="Close">✕</button></header>
      {children}
    </dialog>
  );
}
export function Confirm({ title, message, action, onConfirm, onClose }: { title: string; message: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p>{message}</p>
      <div className="actions">
        <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="danger" onClick={() => { onConfirm(); onClose(); }}>{action}</button>
      </div>
    </Modal>
  );
}
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return <div className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="page-actions">{children}</div></div>;
}
