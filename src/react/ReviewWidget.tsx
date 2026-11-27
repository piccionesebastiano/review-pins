'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { ReviewComment, ReviewStatus } from '../core/types';
import { createClient } from './api';
import { elementLabel, elementUnder, findAnchor, insideWidget, selectorFor, widgetAttribute } from './element-anchor';
import { resolveMessages, type ReviewLocale, type ReviewMessages } from './messages';
import { ReviewPanel, type Draft } from './ReviewPanel';
import { ReviewPins } from './ReviewPins';
import { readString, writeString } from './storage';
import { REVIEW_PINS_CSS } from './styles';
import { useDock } from './useDock';
import { useLocationPath } from './useLocationPath';
import { useOverlayGuard } from './useOverlayGuard';

type Mode = 'idle' | 'picking' | 'writing' | 'list' | 'detail';

export interface ReviewTheme {
  accent?: string;
  accentInk?: string;
  ink?: string;
  paper?: string;
  muted?: string;
  line?: string;
}

export interface ReviewWidgetProps {
  /** URL of the review API (see `createReviewHandler`). Default `/api/review-comments`. */
  endpoint?: string;
  /** Current page path. Default: `location.pathname`, followed across client-side navigations. */
  path?: string;
  /** Built-in texts: `en` (default) or `it`. */
  locale?: ReviewLocale;
  /** Overrides single texts of the chosen locale. */
  messages?: Partial<ReviewMessages>;
  /** Prefix of the localStorage keys (reviewer name, toolbar position, collapsed state). */
  storageKey?: string;
  /** Injects the widget CSS. Set false if you import `review-pins/styles.css` yourself. */
  injectStyles?: boolean;
  theme?: ReviewTheme;
  /** Starting corner of the toolbar (the reviewer can drag it anywhere). Default `bottom-right`. */
  position?: ReviewDockPosition;
}

export type ReviewDockPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const THEME_VARS: Record<keyof ReviewTheme, string> = {
  accent: '--rv-accent', accentInk: '--rv-accent-ink', ink: '--rv-ink', paper: '--rv-paper', muted: '--rv-muted', line: '--rv-line',
};

function themeStyle(theme: ReviewTheme | undefined): CSSProperties | undefined {
  if (!theme) return undefined;
  return Object.fromEntries(Object.entries(theme).filter(([, value]) => value).map(([key, value]) => [THEME_VARS[key as keyof ReviewTheme], value])) as CSSProperties;
}

/** Floating toolbar to pin comments on page elements, with numbered pins and a list per page. */
export function ReviewWidget(props: ReviewWidgetProps) {
  const { endpoint = '/api/review-comments', locale = 'en', storageKey = 'review-pins', injectStyles = true, position = 'bottom-right' } = props;
  const messages = useMemo(() => resolveMessages(locale, props.messages), [locale, props.messages]);
  const client = useMemo(() => createClient(endpoint), [endpoint]);
  const keys = useMemo(() => ({ author: `${storageKey}:author`, collapsed: `${storageKey}:collapsed`, dock: `${storageKey}:dock` }), [storageKey]);
  const pathname = useLocationPath(props.path);
  const [mode, setMode] = useState<Mode>('idle');
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [hover, setHover] = useState<DOMRect | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');
  const [author, setAuthor] = useState('');
  const pickingRef = useRef(false);
  const [collapsed, setCollapsed] = useState(false);
  const dock = useDock(collapsed, keys.dock);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setAuthor(readString(keys.author) ?? ''); setCollapsed(readString(keys.collapsed) === '1'); }, [keys]);

  const toggleCollapsed = (value: boolean) => {
    pickingRef.current = false; setHover(null); setDraft(null); setSelected(null); setMode('idle');
    setCollapsed(value); writeString(keys.collapsed, value ? '1' : '0');
  };

  useEffect(() => {
    let current = true; // a slow answer for the previous page must not replace this page's notes
    setMode('idle'); setDraft(null); setSelected(null);
    client.list(pathname)
      .then(list => { if (current) { setComments(list); setError(''); } })
      .catch(() => { if (current) setError(messages.loadFailed); });
    return () => { current = false; };
  }, [client, pathname, messages.loadFailed]);

  const stopPicking = useCallback(() => { pickingRef.current = false; setHover(null); }, []);

  // While picking, a transparent shield covers the site: no site element receives pointer, mouse or touch
  // events (filters, selects, links reacting on pointerdown stay inert). The target is found under the shield.
  useEffect(() => {
    if (mode !== 'picking') return;
    pickingRef.current = true;
    const block = (event: Event) => { if (!insideWidget(event.target)) { event.preventDefault(); event.stopPropagation(); } };
    document.addEventListener('submit', block, true);
    return () => { document.removeEventListener('submit', block, true); pickingRef.current = false; };
  }, [mode]);

  const closeOverlay = useCallback(() => { stopPicking(); setDraft(null); setSelected(null); setMode('idle'); }, [stopPicking]);
  useOverlayGuard(rootRef, mode !== 'idle', closeOverlay);

  const onShieldMove = (event: ReactPointerEvent) => {
    const target = pickingRef.current ? elementUnder(event.clientX, event.clientY) : null;
    setHover(target ? target.getBoundingClientRect() : null);
  };
  const onShieldClick = (event: ReactMouseEvent) => {
    event.preventDefault(); event.stopPropagation();
    const target = elementUnder(event.clientX, event.clientY);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    setDraft({
      selector: selectorFor(target), elementText: elementLabel(target), rect,
      xRatio: clamp(rect.width ? (event.clientX - rect.left) / rect.width : 0.5),
      yRatio: clamp(rect.height ? (event.clientY - rect.top) / rect.height : 0.5),
    });
    stopPicking(); setMode('writing');
  };

  const save = async (body: string, name: string) => {
    if (!draft) return;
    writeString(keys.author, name); setAuthor(name);
    const created = await client.create({
      pagePath: pathname, selector: draft.selector, elementText: draft.elementText, xRatio: draft.xRatio, yRatio: draft.yRatio,
      viewportWidth: Math.round(window.innerWidth), viewportHeight: Math.round(window.innerHeight), author: name, body,
    });
    setComments(current => [...current, created]);
    setDraft(null); setMode('idle');
  };

  const setStatus = async (id: string, status: ReviewStatus) => {
    try {
      const updated = await client.setStatus(id, status);
      setComments(current => current.map(item => (item.id === id ? updated : item)));
      setError('');
    } catch { setError(messages.statusFailed); }
  };

  const focusComment = (comment: ReviewComment) => {
    setSelected(comment.id); setMode('detail');
    findAnchor(comment.selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const visible = useMemo(() => comments.filter(item => showDone || item.status === 'OPEN'), [comments, showDone]);
  const open = comments.filter(item => item.status === 'OPEN').length;

  return <div ref={rootRef} className="rv-root" style={themeStyle(props.theme)} {...widgetAttribute}>
    {injectStyles && <style>{REVIEW_PINS_CSS}</style>}
    {mode === 'picking' && <div className="rv-shield" aria-hidden="true" onPointerMove={onShieldMove} onClick={onShieldClick}
      onPointerLeave={() => setHover(null)} onContextMenu={event => event.preventDefault()} />}
    {mode === 'picking' && <div className="rv-picking-hint" role="status">{messages.pickHint} · <button type="button" onClick={() => { stopPicking(); setMode('idle'); }}>{messages.cancel}</button></div>}
    {mode === 'picking' && hover && <div className="rv-outline" style={{ top: hover.top, left: hover.left, width: hover.width, height: hover.height }} />}
    {mode === 'writing' && draft && <div className="rv-outline rv-outline-selected" style={{ top: draft.rect.top, left: draft.rect.left, width: draft.rect.width, height: draft.rect.height }} />}
    {!collapsed && <ReviewPins comments={visible} selected={selected} onSelect={focusComment} messages={messages} />}
    {!collapsed && <ReviewPanel mode={mode} draft={draft} author={author} comments={visible} all={comments} selected={selected} showDone={showDone}
      error={error} onShowDone={setShowDone} onSave={save} onStatus={setStatus} onFocus={focusComment} messages={messages}
      onClose={() => { setDraft(null); setSelected(null); setMode('idle'); }} />}
    <div ref={dock.ref} className={`rv-dock rv-dock-${position}${collapsed ? ' rv-dock-collapsed' : ''}`} style={dock.style}>
      {collapsed
        ? <button type="button" className="rv-bubble" {...dock.handlers} aria-label={messages.showLabel(open)}
          onClick={() => { if (!dock.consumeDrag()) toggleCollapsed(false); }}>
          <span aria-hidden="true">💬</span>{open > 0 && <span className="rv-count">{open}</span>}
        </button>
        : <div className="rv-toolbar">
          <span className="rv-handle" {...dock.handlers} role="img" aria-label={messages.dragHandle} title={messages.dragToMove}>⠿</span>
          <button type="button" className="rv-primary" aria-pressed={mode === 'picking'}
            onClick={() => { setDraft(null); setSelected(null); setMode(mode === 'picking' ? 'idle' : 'picking'); }}>
            {mode === 'picking' ? messages.cancel : <>+<span className="rv-label"> {messages.comment}</span></>}
          </button>
          <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode(mode === 'list' ? 'idle' : 'list')}>
            <span className="rv-label">{messages.comments}</span><span className="rv-count">{open}</span>
          </button>
          <button type="button" className="rv-close" onClick={() => toggleCollapsed(true)} aria-label={messages.hideLabel} title={messages.hide}>×</button>
        </div>}
    </div>
  </div>;
}
