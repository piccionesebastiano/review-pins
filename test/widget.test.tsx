// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ReviewWidget } from '../src/react/ReviewWidget';
import { createReviewHandler } from '../src/server/handler';
import { createMemoryStore } from '../src/stores/memory';
import type { ReviewStore } from '../src/core/types';
import { installLayout } from './setup-dom';

const layout = installLayout();
let store: ReviewStore;
let fetchMock: ReturnType<typeof vi.fn>;

function useApi(failing = false) {
  const handler = createReviewHandler({ store, enabled: true, rateLimit: false });
  fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    if (failing) return new Response('{"error":"SERVICE_UNAVAILABLE"}', { status: 503 });
    const headers = { ...(init.headers as Record<string, string>), Host: 'localhost:3000', ...(init.method && init.method !== 'GET' ? { Origin: 'http://localhost:3000' } : {}) };
    return handler(new Request(`http://localhost:3000${input}`, { ...init, headers }));
  });
  vi.stubGlobal('fetch', fetchMock);
}

function page() {
  document.body.insertAdjacentHTML('afterbegin', '<main id="site"><h1>Welcome</h1><form id="f"><button>Send</button></form></main>');
  const heading = document.querySelector('h1')!;
  layout.box(heading, { left: 0, top: 0, width: 400, height: 100 });
  layout.setUnder([heading]);
  return heading;
}

async function addComment(text: string, name = '') {
  fireEvent.click(screen.getByRole('button', { name: /\+\s*Comment/ }));
  const shield = document.querySelector('.rv-shield')!;
  fireEvent.pointerMove(shield, { clientX: 100, clientY: 25 });
  expect(document.querySelector('.rv-outline')).not.toBeNull();
  fireEvent.click(shield, { clientX: 100, clientY: 25 });
  const dialog = await screen.findByRole('dialog', { name: 'New comment' });
  expect(within(dialog).getByText('«Welcome»')).toBeTruthy();
  fireEvent.change(within(dialog).getByLabelText('Comment'), { target: { value: text } });
  if (name) fireEvent.change(within(dialog).getByLabelText('Your name (optional)'), { target: { value: name } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })); });
}

beforeEach(() => { store = createMemoryStore(); localStorage.clear(); window.history.replaceState(null, '', '/products/abc'); });
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('ReviewWidget', () => {
  test('pins a comment on the clicked element and stores page, selector and viewport', async () => {
    useApi();
    page();
    render(<ReviewWidget />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/review-comments?path=%2Fproducts%2Fabc', expect.anything()));
    await addComment('Bigger title please', 'Giulia');
    const [saved] = await store.list();
    expect(saved).toMatchObject({ pagePath: '/products/abc', selector: '#site > h1', elementText: 'Welcome', body: 'Bigger title please', author: 'Giulia', xRatio: 0.25, yRatio: 0.25 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Comment 1: Bigger title please' })).toBeTruthy());
    expect(localStorage.getItem('review-pins:author')).toBe('Giulia');
  });

  test('lists, opens, resolves and reopens a comment', async () => {
    useApi();
    page();
    render(<ReviewWidget />);
    await addComment('Fix spacing');
    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));
    const list = screen.getByRole('dialog', { name: 'Comments on this page' });
    fireEvent.click(within(list).getByRole('button', { name: 'Fix spacing' }));
    const detail = screen.getByRole('dialog', { name: 'Comment' });
    expect(within(detail).getByRole('heading').textContent).toBe('Comment 1');
    await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: 'Mark as resolved' })); });
    expect((await store.list())[0]!.status).toBe('DONE');
    expect(screen.queryByRole('button', { name: /Comment 1:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));
    expect(screen.getByText(/No comments yet/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Show resolved too'));
    fireEvent.click(screen.getByRole('button', { name: 'Fix spacing' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reopen' })); });
    expect((await store.list())[0]!.status).toBe('OPEN');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('requires a body and reports a failed save', async () => {
    useApi();
    page();
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: /\+\s*Comment/ }));
    fireEvent.click(document.querySelector('.rv-shield')!, { clientX: 10, clientY: 10 });
    const dialog = await screen.findByRole('dialog', { name: 'New comment' });
    fireEvent.submit(dialog.querySelector('form')!);
    expect(within(dialog).getByRole('alert').textContent).toBe('Write the comment.');
    fireEvent.change(within(dialog).getByLabelText('Comment'), { target: { value: 'x' } });
    fetchMock.mockResolvedValueOnce(new Response('{"error":"RATE_LIMITED"}', { status: 429 }));
    await act(async () => { fireEvent.submit(dialog.querySelector('form')!); });
    expect(within(dialog).getByRole('alert').textContent).toBe('Comment not saved. Try again.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('while picking, the site does not receive submits and Escape cancels', async () => {
    useApi();
    page();
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: /\+\s*Comment/ }));
    const submitted = vi.fn();
    document.getElementById('f')!.addEventListener('submit', submitted);
    fireEvent.submit(document.getElementById('f')!);
    expect(submitted).not.toHaveBeenCalled();
    layout.setUnder([]);
    fireEvent.click(document.querySelector('.rv-shield')!, { clientX: 1, clientY: 1 }); // nothing under: stays picking
    expect(document.querySelector('.rv-shield')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('.rv-shield')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /\+\s*Comment/ }));
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Cancel' }));
    expect(document.querySelector('.rv-shield')).toBeNull();
  });

  test('starts in the chosen corner', () => {
    useApi();
    render(<ReviewWidget position="top-left" />);
    expect(document.querySelector('.rv-dock')!.className).toContain('rv-dock-top-left');
  });

  test('collapses to a bubble and remembers it', async () => {
    useApi();
    render(<ReviewWidget storageKey="demo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide comments and show the full site' }));
    expect(localStorage.getItem('demo:collapsed')).toBe('1');
    const bubble = screen.getByRole('button', { name: /Show comments \(0 open\)/ });
    fireEvent.click(bubble);
    expect(screen.getByRole('button', { name: /\+\s*Comment/ })).toBeTruthy();
  });

  test('the toolbar can be dragged; the drag does not count as a click; position is remembered', async () => {
    useApi();
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide comments and show the full site' }));
    const bubble = screen.getByRole('button', { name: /Show comments/ });
    fireEvent.pointerDown(bubble, { button: 0, clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(bubble, { clientX: 22, clientY: 21, pointerId: 1 }); // under the threshold
    fireEvent.pointerMove(bubble, { clientX: 220, clientY: 120, pointerId: 1 });
    fireEvent.pointerUp(bubble, { clientX: 220, clientY: 120, pointerId: 1 });
    fireEvent.click(bubble);
    expect(screen.getByRole('button', { name: /Show comments/ })).toBeTruthy(); // still collapsed
    expect(JSON.parse(localStorage.getItem('review-pins:dock')!)).toEqual({ x: 200, y: 100 }); // jsdom boxes start at 0,0
    cleanup();
    render(<ReviewWidget />);
    await waitFor(() => expect((document.querySelector('.rv-dock') as HTMLElement).style.left).toBe('200px'));
  });

  test('reports a failed load and a failed status change', async () => {
    useApi(true);
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: /Comments/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Comments not loaded. Reload the page.'));
  });

  test('status change failure is shown in the detail', async () => {
    useApi();
    page();
    render(<ReviewWidget />);
    await addComment('Check this');
    fireEvent.click(await screen.findByRole('button', { name: 'Comment 1: Check this' }));
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 500 }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mark as resolved' })); });
    expect(screen.getByRole('alert').textContent).toBe('Status not updated. Try again.');
  });

  test('Italian texts, overrides, theme, endpoint and explicit path', async () => {
    useApi();
    const { rerender } = render(<ReviewWidget locale="it" messages={{ comments: 'Note' }} theme={{ accent: 'rebeccapurple', muted: '' }} endpoint="/api/review-comments" path="/a" />);
    expect(screen.getByRole('button', { name: /\+\s*Commenta/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Note/ })).toBeTruthy();
    expect((document.querySelector('.rv-root') as HTMLElement).style.getPropertyValue('--rv-accent')).toBe('rebeccapurple');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/review-comments?path=%2Fa', expect.anything()));
    rerender(<ReviewWidget locale="it" path="/b" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/review-comments?path=%2Fb', expect.anything()));
  });

  test('follows client-side navigation without a router and can skip style injection', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useApi();
    render(<ReviewWidget injectStyles={false} />);
    expect(document.querySelector('.rv-root style')).toBeNull();
    window.history.pushState(null, '', '/next-page');
    await act(async () => { vi.advanceTimersByTime(500); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/review-comments?path=%2Fnext-page', expect.anything()));
    vi.useRealTimers();
  });

  test('keeps working above pages that make everything else inert', async () => {
    useApi();
    render(<ReviewWidget />);
    const root = document.querySelector('.rv-root') as HTMLElement & { inert: boolean };
    root.inert = true;
    await waitFor(() => expect(root.inert).toBe(false));
  });

  test('works when localStorage throws', async () => {
    useApi();
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    vi.stubGlobal('localStorage', broken);
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide comments and show the full site' }));
    expect(screen.getByRole('button', { name: /Show comments/ })).toBeTruthy();
  });
});
