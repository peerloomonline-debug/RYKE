import { useEffect, useRef } from 'react';

/** Signs out after a period without input. Uses wall-clock checks so a sleeping laptop still expires. */
export function useIdleLogout(minutes: number, logout: () => void) {
  const last = useRef(Date.now());
  useEffect(() => {
    const KEY = 'ryke:last-activity';
    const touch = () => { last.current = Date.now(); try { localStorage.setItem(KEY, String(last.current)); } catch { /* private mode */ } };
    touch();
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      let other = 0;
      try { other = Number(localStorage.getItem(KEY)) || 0; } catch { /* ignore */ }
      if (Date.now() - Math.max(other, last.current) > minutes * 60000) logout();
    }, 15000);
    return () => { clearInterval(timer); events.forEach((e) => window.removeEventListener(e, touch)); };
  }, [minutes, logout]);
}
