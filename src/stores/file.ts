import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { NewReviewComment, ReviewComment, ReviewFilter, ReviewStatus, ReviewStore } from '../core/types';
import { assertRoom, buildComment, newId, select, withStatus } from './shared';

export interface FileStoreOptions {
  now?: () => Date;
  /** Refuse new notes beyond this many (default 5000). */
  maxComments?: number;
}

interface FileShape { version: 1; comments: ReviewComment[] }

function parseFile(raw: string, path: string): ReviewComment[] {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error(`review-pins: ${path} is not valid JSON`); }
  const comments = (data as Partial<FileShape> | null)?.comments;
  if (!Array.isArray(comments)) throw new Error(`review-pins: ${path} has no "comments" array`);
  const broken = comments.findIndex(item => !item || typeof item !== 'object' || typeof item.id !== 'string'
    || typeof item.createdAt !== 'string' || typeof item.pagePath !== 'string');
  if (broken >= 0) throw new Error(`review-pins: ${path} has an invalid note at index ${broken}`);
  return comments as ReviewComment[];
}

const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10_000;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Cross-process lock (dev server and CLI on the same file): `<file>.lock` created exclusively, stale ones removed. */
async function withFileLock<T>(path: string, task: () => Promise<T>): Promise<T> {
  const lock = `${path}.lock`;
  await mkdir(dirname(path), { recursive: true });
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { await (await open(lock, 'wx')).close(); break; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const age = await stat(lock).then(info => Date.now() - info.mtimeMs, () => 0);
      if (age > LOCK_STALE_MS) { await rm(lock, { force: true }); continue; }
      if (Date.now() > deadline) throw new Error(`review-pins: ${lock} is held by another process`);
      await pause(25);
    }
  }
  try { return await task(); } finally { await rm(lock, { force: true }); }
}

/**
 * Keeps notes in a JSON file (Node.js only). Changes are serialised in this process and, through a lock file,
 * with other processes (the CLI); the file is replaced atomically. For a team sharing notes, prefer PostgreSQL.
 */
export function createFileStore(path: string, options: FileStoreOptions = {}): ReviewStore {
  const now = options.now ?? (() => new Date());
  let queue: Promise<unknown> = Promise.resolve();

  const load = async (): Promise<ReviewComment[]> => {
    try { return parseFile(await readFile(path, 'utf8'), path); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  };
  const save = async (comments: ReviewComment[]): Promise<void> => {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
    const content: FileShape = { version: 1, comments };
    await writeFile(temporary, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
    await rename(temporary, path);
  };
  /** Runs read-modify-write steps one at a time, even when a previous step failed. */
  const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  return {
    list: (filter?: ReviewFilter) => exclusive(async () => select(await load(), filter)),
    create: (input: NewReviewComment) => exclusive(() => withFileLock(path, async () => {
      const comments = await load();
      assertRoom(comments.length, options.maxComments);
      const created = buildComment(input, newId(), now());
      await save([...comments, created]);
      return created;
    })),
    setStatus: (id: string, status: ReviewStatus) => exclusive(() => withFileLock(path, async () => {
      const comments = await load();
      const current = comments.find(item => item.id === id);
      if (!current) return null;
      const updated = withStatus(current, status, now());
      await save(comments.map(item => (item.id === id ? updated : item)));
      return updated;
    })),
  };
}
