'use client';
import { useEffect, useState } from 'react';

const current = () => (typeof location === 'undefined' ? '/' : location.pathname || '/');

/**
 * The current pathname without depending on a router. History API navigations do not fire an event,
 * so a cheap check also runs on an interval; pass `path` to the widget to use your router instead.
 */
export function useLocationPath(explicit: string | undefined, intervalMs = 400): string {
  const [path, setPath] = useState(() => explicit ?? current());
  useEffect(() => {
    if (explicit !== undefined) { setPath(explicit); return; }
    const sync = () => setPath(previous => (previous === current() ? previous : current()));
    sync();
    window.addEventListener('popstate', sync);
    const timer = window.setInterval(sync, intervalMs);
    return () => { window.removeEventListener('popstate', sync); window.clearInterval(timer); };
  }, [explicit, intervalMs]);
  return path;
}
