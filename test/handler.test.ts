import { describe, expect, test, vi } from 'vitest';
import { createReviewHandler, guardRequest, type ReviewHandlerOptions } from '../src/server/handler';
import { readJsonBody } from '../src/server/body';
import { hostAllowed, hostnameOf, isLoopbackHost } from '../src/server/hosts';
import { createMemoryRateLimiter } from '../src/server/rate-limit';
import { createMemoryStore } from '../src/stores/memory';
import type { ReviewComment, ReviewStore } from '../src/core/types';
import { note } from './fixtures';

const ORIGIN = 'http://localhost:3000';
const ENDPOINT = `${ORIGIN}/api/review-comments`;

function request(method: string, init: { body?: unknown; host?: string; origin?: string | null; query?: string; headers?: Record<string, string> } = {}) {
  const host = init.host ?? 'localhost:3000';
  const origin = init.origin === undefined ? (method === 'GET' ? null : `http://${host}`) : init.origin;
  const headers: Record<string, string> = { Host: host, ...(origin ? { Origin: origin } : {}), ...init.headers };
  if (init.body !== undefined) headers['Content-Type'] ??= 'application/json';
  return new Request(`${ENDPOINT}${init.query ?? ''}`, {
    method, headers, ...(init.body !== undefined ? { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) } : {}),
  });
}

const handler = (options: Partial<ReviewHandlerOptions> = {}) => createReviewHandler({ store: createMemoryStore(), enabled: true, ...options });
const json = async (response: Response) => response.json() as Promise<{ data?: unknown; error?: string; field?: string }>;

describe('createReviewHandler', () => {
  test('creates, lists by page and changes status', async () => {
    const handle = handler();
    const created = await handle(request('POST', { body: note() }));
    expect(created.status).toBe(201);
    expect(created.headers.get('cache-control')).toBe('no-store');
    expect(created.headers.get('x-robots-tag')).toContain('noindex');
    const comment = (await json(created)).data as ReviewComment;
    expect(comment).toMatchObject({ pagePath: '/products/abc', device: 'mobile', status: 'OPEN' });

    const listed = await handle(request('GET', { query: '?path=%2Fproducts%2Fabc' }));
    expect(listed.status).toBe(200);
    expect(((await json(listed)).data as ReviewComment[]).map(item => item.id)).toEqual([comment.id]);
    expect((await json(await handle(request('GET', { query: '?path=/x' })))).data).toEqual([]);

    const done = await handle(request('PATCH', { body: { id: comment.id, status: 'DONE' } }));
    expect(((await json(done)).data as ReviewComment).status).toBe('DONE');
    expect((await json(await handle(request('GET', { query: '?status=OPEN' })))).data).toEqual([]);
    const missing = await handle(request('PATCH', { body: { id: '00000000-0000-4000-8000-000000000000', status: 'DONE' } }));
    expect(missing.status).toBe(404);
  });

  test('answers 404 when disabled, by default outside development', async () => {
    expect((await handler({ enabled: false })(request('GET'))).status).toBe(404);
    let on = false;
    const toggled = handler({ enabled: () => on });
    expect((await toggled(request('GET'))).status).toBe(404);
    on = true;
    expect((await toggled(request('GET'))).status).toBe(200);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await createReviewHandler({ store: createMemoryStore() })(request('GET'))).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'development');
    expect((await createReviewHandler({ store: createMemoryStore() })(request('GET'))).status).toBe(200);
    vi.unstubAllEnvs();
  });

  test('refuses invalid input with the field name', async () => {
    const response = await handler()(request('POST', { body: note({ body: ' ' }) }));
    expect(response.status).toBe(422);
    expect(await json(response)).toEqual({ error: 'INVALID_INPUT', field: 'body' });
    expect((await handler()(request('GET', { query: '?path=nope' }))).status).toBe(422);
    expect((await handler()(request('GET', { query: '?status=MAYBE' }))).status).toBe(422);
  });

  test('checks content type, JSON and body size', async () => {
    expect((await handler()(request('POST', { body: 'x', headers: { 'Content-Type': 'text/plain' } }))).status).toBe(415);
    expect((await handler()(request('POST', { body: '{oops' }))).status).toBe(400);
    expect((await handler({ maxBodyBytes: 100 })(request('POST', { body: note({ body: 'x'.repeat(500) }) }))).status).toBe(413);
  });

  test('answers 507 when the store is full', async () => {
    const handle = handler({ store: createMemoryStore({ maxComments: 0 }) });
    const response = await handle(request('POST', { body: note() }));
    expect(response.status).toBe(507);
    expect(await json(response)).toEqual({ error: 'STORE_FULL' });
  });

  test('refuses other methods with Allow', async () => {
    const response = await handler()(request('DELETE'));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, POST, PATCH');
  });

  test('rate limits reads and writes separately', async () => {
    const handle = handler({ rateLimit: { readsPerMinute: 2, writesPerMinute: 1 } });
    expect((await handle(request('GET'))).status).toBe(200);
    expect((await handle(request('GET'))).status).toBe(200);
    expect((await handle(request('GET'))).status).toBe(429);
    expect((await handle(request('POST', { body: note() }))).status).toBe(201);
    expect((await handle(request('POST', { body: note() }))).status).toBe(429);
    const unlimited = handler({ rateLimit: false });
    for (let index = 0; index < 5; index += 1) expect((await unlimited(request('GET'))).status).toBe(200);
    const custom = handler({ rateLimit: { take: async kind => kind === 'read' } });
    expect((await custom(request('GET'))).status).toBe(200);
    expect((await custom(request('POST', { body: note() }))).status).toBe(429);
  });

  test('hides store failures behind 503 and reports them', async () => {
    const onError = vi.fn();
    const broken: ReviewStore = { list: () => Promise.reject(new Error('db down')), create: vi.fn(), setStatus: vi.fn() };
    const response = await handler({ store: broken, onError })(request('GET'));
    expect(response.status).toBe(503);
    expect(await json(response)).toEqual({ error: 'SERVICE_UNAVAILABLE' });
    expect(onError).toHaveBeenCalledOnce();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await handler({ store: broken })(request('GET'));
    expect(log.mock.calls[0]?.join(' ')).toContain('db down');
    log.mockRestore();
  });
});

describe('guardRequest', () => {
  const tunnel = ['*.ngrok-free.app'];
  test('answers on loopback and declared hosts only, same origin', () => {
    expect(() => guardRequest(request('POST', { body: {} }))).not.toThrow();
    expect(() => guardRequest(request('POST', { host: 'abc.ngrok-free.app', origin: 'https://abc.ngrok-free.app', body: {} }), tunnel)).not.toThrow();
    expect(() => guardRequest(request('GET', { host: 'abc.ngrok-free.app' }), tunnel)).not.toThrow();
    expect(() => guardRequest(request('POST', { host: 'abc.ngrok-free.app', origin: null, body: {} }), tunnel)).toThrow(/ORIGIN_DENIED/);
    expect(() => guardRequest(request('POST', { host: 'abc.ngrok-free.app', origin: 'https://attacker.example', body: {} }), tunnel)).toThrow(/ORIGIN_DENIED/);
    expect(() => guardRequest(request('GET', { origin: 'https://attacker.example' }))).toThrow(/ORIGIN_DENIED/);
    expect(() => guardRequest(request('GET', { headers: { 'Sec-Fetch-Site': 'cross-site' } }))).toThrow(/ORIGIN_DENIED/);
    expect(() => guardRequest(request('POST', { host: 'evil.example', body: {} }), tunnel)).toThrow(/NOT_FOUND/);
    expect(() => guardRequest(request('GET', { host: 'abc.ngrok-free.app' }))).toThrow(/NOT_FOUND/);
  });
});

describe('hosts', () => {
  test('loopback', () => {
    ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]'].forEach(host => expect(isLoopbackHost(host)).toBe(true));
    ['example.com', '128.0.0.1', '10.0.0.1'].forEach(host => expect(isLoopbackHost(host)).toBe(false));
  });
  test('rules: exact, wildcard, RegExp, function', () => {
    expect(hostAllowed('192.168.1.20', ['192.168.1.20'])).toBe(true);
    expect(hostAllowed('a.tunnel.dev', ['*.tunnel.dev'])).toBe(true);
    expect(hostAllowed('tunnel.dev', ['*.tunnel.dev'])).toBe(false);
    expect(hostAllowed('eviltunnel.dev', ['*.tunnel.dev'])).toBe(false);
    expect(hostAllowed('preview-7.example.com', [/^preview-\d+\.example\.com$/])).toBe(true);
    expect(hostAllowed('x.dev', host => host === 'x.dev')).toBe(true);
    expect(hostAllowed('x.dev', [''])).toBe(false);
    const global = /\.ngrok-free\.app$/g;
    expect([1, 2, 3].map(() => hostAllowed('a.ngrok-free.app', [global]))).toEqual([true, true, true]);
  });
  test('hostnameOf refuses anything but host[:port]', () => {
    expect(hostnameOf('localhost:3000')).toBe('localhost');
    expect(hostnameOf('Example.com')).toBe('example.com');
    expect(hostnameOf('localhost:80')).toBe('localhost');
    expect(hostnameOf('evil.com/x')).toBeNull();
    expect(hostnameOf('user@evil.com')).toBeNull();
    expect(hostnameOf('bad host')).toBeNull();
  });
});

test('memory rate limiter resets every minute', () => {
  let time = 0;
  const limiter = createMemoryRateLimiter({ writesPerMinute: 1, now: () => time });
  expect(limiter.take('write')).toBe(true);
  expect(limiter.take('write')).toBe(false);
  time = 60_000;
  expect(limiter.take('write')).toBe(true);
});

test('readJsonBody needs a body', async () => {
  await expect(readJsonBody(new Request(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' } }))).rejects.toThrow(/INVALID_JSON/);
});
