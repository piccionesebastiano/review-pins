'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { readString, writeString } from './storage';

export interface DockPosition { x: number; y: number }

const MARGIN = 8;
const DRAG_THRESHOLD = 5;

function readPosition(key: string): DockPosition | null {
  try {
    const value: unknown = JSON.parse(readString(key) ?? 'null');
    if (value && typeof value === 'object' && Number.isFinite((value as DockPosition).x) && Number.isFinite((value as DockPosition).y)) {
      return { x: (value as DockPosition).x, y: (value as DockPosition).y };
    }
  } catch { /* storage unavailable or corrupt: default corner */ }
  return null;
}
function writePosition(key: string, position: DockPosition) {
  writeString(key, JSON.stringify(position));
}

function clamp(position: DockPosition, element: HTMLElement | null): DockPosition {
  const width = element?.offsetWidth ?? 0, height = element?.offsetHeight ?? 0;
  return {
    x: Math.min(Math.max(MARGIN, position.x), Math.max(MARGIN, window.innerWidth - width - MARGIN)),
    y: Math.min(Math.max(MARGIN, position.y), Math.max(MARGIN, window.innerHeight - height - MARGIN)),
  };
}

/**
 * A fixed element the reviewer can drag anywhere (mouse or finger) so it never hides what they need to see.
 * Without a saved position it sits in the default corner set by CSS. A drag never counts as a click.
 */
export function useDock(layoutKey: unknown, storageKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<DockPosition | null>(null);
  const drag = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean; last: DockPosition | null } | null>(null);
  const justDragged = useRef(false);

  useEffect(() => { const saved = readPosition(storageKey); if (saved) setPosition(clamp(saved, ref.current)); }, [storageKey]);

  // Keep it on screen when the window or the dock itself changes size (collapsed bubble vs full toolbar).
  useEffect(() => {
    const fit = () => setPosition(current => (current ? clamp(current, ref.current) : current));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [layoutKey]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !ref.current) return;
    justDragged.current = false;
    const rect = ref.current.getBoundingClientRect();
    drag.current = { startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top, moved: false, last: null };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.startX, dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.moved = true;
    // Kept here, not read back from the DOM: the release can arrive before React paints the last move.
    state.last = clamp({ x: state.originX + dx, y: state.originY + dy }, ref.current);
    setPosition(state.last);
  }, []);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!state?.moved || !state.last) return;
    justDragged.current = true;
    writePosition(storageKey, state.last);
  }, [storageKey]);

  /** True once right after a drag: the click that ends a drag must not also open or close things. */
  const consumeDrag = useCallback(() => { const value = justDragged.current; justDragged.current = false; return value; }, []);

  const style: CSSProperties | undefined = position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined;
  const handlers = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
  return { ref, style, handlers, consumeDrag };
}
