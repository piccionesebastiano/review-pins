import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createReviewHandler } from '../src/server/handler';
import { toNodeListener } from '../src/server/node';
import { createMemoryStore } from '../src/stores/memory';
import { note } from './fixtures';

let server: Server;
let base = '';
beforeAll(async () => {
  const listener = toNodeListener(createReviewHandler({ store: createMemoryStore(), enabled: true }));
  server = createServer((req, res) => { void listener(req, res); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

test('serves the API over node:http', async () => {
  const created = await fetch(`${base}/api/review-comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(note()),
  });
  expect(created.status).toBe(201);
  const listed = await fetch(`${base}/api/review-comments?path=/products/abc`);
  expect(((await listed.json()) as { data: unknown[] }).data).toHaveLength(1);
  const crossSite = await fetch(`${base}/api/review-comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify(note()),
  });
  expect(crossSite.status).toBe(403);
});

test('works after a body parser already read the stream (express.json())', async () => {
  const handle = toNodeListener(createReviewHandler({ store: createMemoryStore(), enabled: true }));
  const parsed = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => { Object.assign(req, { body: raw ? JSON.parse(raw) : undefined }); void handle(req, res); });
  });
  await new Promise<void>(resolve => parsed.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(parsed.address() as AddressInfo).port}`;
  const response = await fetch(`${url}/api/review-comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(note()),
  });
  expect(response.status).toBe(201);
  await new Promise<void>(resolve => parsed.close(() => resolve()));
});

test('answers 500 when the handler itself throws', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const listener = toNodeListener(() => Promise.reject(new Error('boom')));
  const failing = createServer((req, res) => { void listener(req, res); });
  await new Promise<void>(resolve => failing.listen(0, '127.0.0.1', resolve));
  const response = await fetch(`http://127.0.0.1:${(failing.address() as AddressInfo).port}/`);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: 'SERVICE_UNAVAILABLE' });
  await new Promise<void>(resolve => failing.close(() => resolve()));
  log.mockRestore();
});
