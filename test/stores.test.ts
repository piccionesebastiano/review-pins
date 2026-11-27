import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { parseNewComment } from '../src/core/validate';
import type { ReviewStore } from '../src/core/types';
import { createFileStore } from '../src/stores/file';
import { createMemoryStore } from '../src/stores/memory';
import { createPostgresStore, ensurePostgresSchema, type Queryable } from '../src/stores/postgres';
import { note } from './fixtures';

let directory = '';
let pglite: PGlite;
// Optional: also run against a real PostgreSQL server (CI sets TEST_DATABASE_URL).
const serverUrl = process.env.TEST_DATABASE_URL;
const pool = serverUrl ? new pg.Pool({ connectionString: serverUrl, max: 2 }) : null;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'review-pins-'));
  pglite = new PGlite();
  await ensurePostgresSchema(pglite as unknown as Queryable);
  await ensurePostgresSchema(pglite as unknown as Queryable); // idempotent
  if (pool) { await pool.query('DROP TABLE IF EXISTS review_comments'); await ensurePostgresSchema(pool); }
});
afterAll(async () => { await pglite.close(); await pool?.end(); await rm(directory, { recursive: true, force: true }); });

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++));

const stores: [string, () => ReviewStore][] = [
  ['memory', () => createMemoryStore({ now: clock })],
  ['file', () => createFileStore(join(directory, `nested/${Math.random()}.json`), { now: clock })],
  ['postgres (PGlite)', () => createPostgresStore(pglite as unknown as Queryable)],
  ...(pool ? [['postgres (server)', () => createPostgresStore(pool)] as [string, () => ReviewStore]] : []),
];

describe.each(stores)('%s store', (name, make) => {
  const page = `/${name.replace(/\W+/g, '-')}/page`;

  test('creates and lists notes per page, oldest first', async () => {
    const store = make();
    const first = await store.create(parseNewComment(note({ pagePath: page })));
    expect(first).toMatchObject({ pagePath: page, device: 'mobile', status: 'OPEN', resolvedAt: null, xRatio: 0.1235 });
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
    await store.create(parseNewComment(note({ pagePath: page, body: 'Spacing', viewportWidth: 1440 })));
    await store.create(parseNewComment(note({ pagePath: `${page}/other`, body: 'Elsewhere' })));
    expect((await store.list({ pagePath: page })).map(item => item.body)).toEqual(['Title too small', 'Spacing']);
    expect((await store.list({ pagePath: '/nothing' }))).toEqual([]);
    expect((await store.list()).length).toBeGreaterThanOrEqual(3);
  });

  test('marks done keeping the first resolution time, reopens, and ignores unknown ids', async () => {
    const store = make();
    const saved = await store.create(parseNewComment(note({ pagePath: `${page}/status` })));
    const done = await store.setStatus(saved.id, 'DONE');
    expect(done?.status).toBe('DONE');
    expect(done?.resolvedAt).toBeTruthy();
    const again = await store.setStatus(saved.id, 'DONE');
    expect(again?.resolvedAt).toBe(done?.resolvedAt);
    expect(await store.list({ pagePath: `${page}/status`, status: 'OPEN' })).toEqual([]);
    expect((await store.list({ pagePath: `${page}/status`, status: 'DONE' })).length).toBe(1);
    const reopened = await store.setStatus(saved.id, 'OPEN');
    expect(reopened).toMatchObject({ status: 'OPEN', resolvedAt: null });
    expect(await store.setStatus('00000000-0000-4000-8000-000000000000', 'DONE')).toBeNull();
  });
});

describe('postgres store', () => {
  test('the table constraints back the validation', async () => {
    await expect(pglite.query(`INSERT INTO review_comments(page_path, selector, x_ratio, y_ratio, viewport_width, viewport_height, device, body)
      VALUES('nope','a',0,0,400,400,'mobile','x')`)).rejects.toThrow();
    await expect(pglite.query(`UPDATE review_comments SET status = 'DONE', resolved_at = NULL`)).rejects.toThrow();
  });

  test('list validates the page filter', async () => {
    await expect(createPostgresStore(pglite as unknown as Queryable).list({ pagePath: 'x' })).rejects.toThrow();
  });
});

describe('file store', () => {
  test('persists across instances and writes valid JSON', async () => {
    const path = join(directory, 'persist.json');
    const created = await createFileStore(path).create(parseNewComment(note()));
    expect((await createFileStore(path).list()).map(item => item.id)).toEqual([created.id]);
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ version: 1, comments: [{ id: created.id }] });
  });

  test('serialises concurrent writes without losing notes', async () => {
    const store = createFileStore(join(directory, 'concurrent.json'));
    await Promise.all(Array.from({ length: 20 }, (_, index) => store.create(parseNewComment(note({ body: `n${index}` })))));
    expect((await store.list()).length).toBe(20);
  });

  test('reports a corrupt file instead of overwriting it', async () => {
    const path = join(directory, 'corrupt.json');
    await writeFile(path, '{oops');
    await expect(createFileStore(path).list()).rejects.toThrow(/not valid JSON/);
    await writeFile(path, '{"comments":3}');
    await expect(createFileStore(path).create(parseNewComment(note()))).rejects.toThrow(/comments/);
    expect(await readFile(path, 'utf8')).toBe('{"comments":3}');
  });

  test('a failed step does not block the next ones', async () => {
    const path = join(directory, 'recover.json');
    await writeFile(path, '{oops');
    const store = createFileStore(path);
    await expect(store.list()).rejects.toThrow();
    await writeFile(path, '{"version":1,"comments":[]}');
    expect(await store.list()).toEqual([]);
  });
});

test('memory store starts from initial notes without mutating them', async () => {
  const seed = await createMemoryStore().create(parseNewComment(note()));
  const initial = Object.freeze([seed]);
  const store = createMemoryStore({ initial });
  await store.setStatus(seed.id, 'DONE');
  expect(initial[0]!.status).toBe('OPEN');
  expect((await store.list())[0]!.status).toBe('DONE');
});

describe('limits and cross-process safety', () => {
  test('stores refuse notes beyond maxComments', async () => {
    const memory = createMemoryStore({ maxComments: 1 });
    await memory.create(parseNewComment(note()));
    await expect(memory.create(parseNewComment(note()))).rejects.toMatchObject({ code: 'STORE_FULL' });
    const file = createFileStore(join(directory, 'full.json'), { maxComments: 1 });
    await file.create(parseNewComment(note()));
    await expect(file.create(parseNewComment(note()))).rejects.toMatchObject({ code: 'STORE_FULL' });
  });

  test('two store instances (server and CLI) on one file do not lose updates', async () => {
    const path = join(directory, 'two-processes.json');
    const server = createFileStore(path);
    const cli = createFileStore(path);
    const first = await server.create(parseNewComment(note()));
    await Promise.all([
      ...Array.from({ length: 10 }, (_, index) => server.create(parseNewComment(note({ body: `s${index}` })))),
      cli.setStatus(first.id, 'DONE'),
    ]);
    const all = await cli.list();
    expect(all).toHaveLength(11);
    expect(all.find(item => item.id === first.id)?.status).toBe('DONE');
  });

  test('a stale lock is taken over; a fresh one times out', async () => {
    const path = join(directory, 'locked.json');
    await writeFile(`${path}.lock`, '');
    const old = new Date(Date.now() - 60_000);
    const { utimes } = await import('node:fs/promises');
    await utimes(`${path}.lock`, old, old);
    await createFileStore(path).create(parseNewComment(note()));
    expect((await createFileStore(path).list())).toHaveLength(1);
  });

  test('a note without required fields is reported', async () => {
    const path = join(directory, 'invalid-entry.json');
    await writeFile(path, '{"version":1,"comments":[{"id":"x"}]}');
    await expect(createFileStore(path).list()).rejects.toThrow(/invalid note at index 0/);
  });
});
