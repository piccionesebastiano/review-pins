'use client';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ReviewComment } from '../core/types';
import type { ReviewMessages } from './messages';

export interface Draft {
  selector: string; elementText: string; xRatio: number; yRatio: number; rect: DOMRect;
}

function when(value: string, locale: string): string {
  try { return new Date(value).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  catch { return value; }
}

interface ReviewPanelProps {
  mode: string;
  draft: Draft | null;
  author: string;
  comments: ReviewComment[];
  all: ReviewComment[];
  selected: string | null;
  showDone: boolean;
  error: string;
  onShowDone: (value: boolean) => void;
  onSave: (body: string, author: string) => Promise<void>;
  onStatus: (id: string, status: 'OPEN' | 'DONE') => Promise<void>;
  onFocus: (comment: ReviewComment) => void;
  onClose: () => void;
  messages: ReviewMessages;
}

function Meta({ comment, messages }: { comment: ReviewComment; messages: ReviewMessages }) {
  return <p className="rv-meta">
    <span className={`rv-device rv-device-${comment.device}`}>{messages.device[comment.device]} {comment.viewportWidth}px</span>
    {comment.author && <span>{comment.author}</span>}<span>{when(comment.createdAt, messages.dateLocale)}</span>
  </p>;
}

function StatusButton({ comment, onStatus, messages }: { comment: ReviewComment; onStatus: ReviewPanelProps['onStatus']; messages: ReviewMessages }) {
  return <button type="button" onClick={() => void onStatus(comment.id, comment.status === 'OPEN' ? 'DONE' : 'OPEN')}>
    {comment.status === 'OPEN' ? messages.markDone : messages.reopen}
  </button>;
}

function WriteForm({ draft, author, onSave, onClose, messages }: Pick<ReviewPanelProps, 'author' | 'onSave' | 'onClose' | 'messages'> & { draft: Draft }) {
  const [body, setBody] = useState('');
  const [name, setName] = useState(author);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) { setError(messages.bodyRequired); return; }
    setBusy(true); setError('');
    try { await onSave(body.trim(), name.trim()); }
    catch { setError(messages.saveFailed); setBusy(false); }
  };
  return <form onSubmit={submit} className="rv-form">
    <h2>{messages.newComment}</h2>
    {draft.elementText && <p className="rv-quote">«{draft.elementText}»</p>}
    <label>{messages.commentField}<textarea ref={field} value={body} maxLength={2000} rows={4} onChange={event => setBody(event.target.value)} /></label>
    <label>{messages.nameField}<input value={name} maxLength={60} onChange={event => setName(event.target.value)} autoComplete="name" /></label>
    {error && <p role="alert" className="rv-error">{error}</p>}
    <div className="rv-actions">
      <button type="button" onClick={onClose}>{messages.cancel}</button>
      <button type="submit" className="rv-primary" disabled={busy}>{busy ? messages.saving : messages.save}</button>
    </div>
  </form>;
}

export function ReviewPanel(props: ReviewPanelProps) {
  const { mode, draft, comments, all, selected, showDone, error, onShowDone, onStatus, onFocus, onClose, messages } = props;
  if (mode === 'writing' && draft) {
    return <section className="rv-panel" role="dialog" aria-label={messages.newComment}><WriteForm draft={draft} author={props.author} onSave={props.onSave} onClose={onClose} messages={messages} /></section>;
  }
  const current = all.find(item => item.id === selected);
  if (mode === 'detail' && current) {
    const number = comments.findIndex(item => item.id === current.id) + 1;
    return <section className="rv-panel" role="dialog" aria-label={messages.commentTitle(null)}>
      <h2>{messages.commentTitle(number > 0 ? number : null)}</h2>
      <Meta comment={current} messages={messages} />
      {current.elementText && <p className="rv-quote">«{current.elementText}»</p>}
      <p className="rv-body">{current.body}</p>
      {error && <p role="alert" className="rv-error">{error}</p>}
      <div className="rv-actions"><button type="button" onClick={onClose}>{messages.close}</button><StatusButton comment={current} onStatus={onStatus} messages={messages} /></div>
    </section>;
  }
  if (mode !== 'list') return null;
  return <section className="rv-panel rv-list" role="dialog" aria-label={messages.pageComments}>
    <h2>{messages.pageComments}</h2>
    <label className="rv-check"><input type="checkbox" checked={showDone} onChange={event => onShowDone(event.target.checked)} /> {messages.showResolved}</label>
    {error && <p role="alert" className="rv-error">{error}</p>}
    {comments.length === 0 ? <p>{messages.empty}</p> : <ol>
      {comments.map(comment => <li key={comment.id} className={comment.status === 'DONE' ? 'rv-done' : ''}>
        <button type="button" className="rv-link" onClick={() => onFocus(comment)}>{comment.body}</button>
        <Meta comment={comment} messages={messages} />
      </li>)}
    </ol>}
    <div className="rv-actions"><button type="button" onClick={onClose}>{messages.close}</button></div>
  </section>;
}
