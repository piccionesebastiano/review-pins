'use client';
import { useEffect, useRef, type RefObject } from 'react';

/**
 * Keeps the review overlay usable above the site's own modal layers (e.g. the phone booking sheet):
 * - pages that isolate a panel set `inert` on every sibling, the overlay included: the attribute is removed again;
 * - while the overlay is busy (picking, writing, reading), Esc closes the overlay only, not the sheet underneath.
 */
export function useOverlayGuard(root: RefObject<HTMLElement | null>, busy: boolean, onEscape: () => void): void {
  const state = useRef({ busy, onEscape });
  useEffect(() => { state.current = { busy, onEscape }; }, [busy, onEscape]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const keepInteractive = () => { if (element.inert) element.inert = false; };
    keepInteractive();
    const observer = new MutationObserver(keepInteractive);
    observer.observe(element, { attributes: true, attributeFilter: ['inert'] });
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !state.current.busy) return;
      event.stopPropagation();
      state.current.onEscape();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
