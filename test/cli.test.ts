import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { formatComments, main, parseArgs, run, version } from '../src/cli';
import { parseNewComment } from '../src/core/validate';
import { createFileStore } from '../src/stores/file';
import { note } from './fixtures';

let directory = '';
let file = '';
let id = '';
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'review-pins-cli-'));
  file = join(directory, 'comments.json');
  id = (await createFileStore(file).create(parseNewComment(note({ body: 'Line one\nline two' })))).id;
  await createFileStore(file).create(parseNewComment(note({ pagePath: '/other', author: '', elementText: '' })));
});
afterAll(() => rm(directory, { recursive: true, force: true }));

const capture = async (argv: string[]) => {
  const lines: string[] = [];
  const code = await run(argv, line => lines.push(line));
  return { code, text: lines.join('\n') };
};

test('parseArgs', () => {
  expect(parseArgs([])).toMatchObject({ command: 'list', all: false, json: false });
  expect(parseArgs(['done', 'abc', '--file', 'x.json'])).toMatchObject({ command: 'done', id: 'abc', file: 'x.json' });
  expect(() => parseArgs(['--file'])).toThrow(/needs a value/);
  expect(() => parseArgs(['--nope'])).toThrow(/Unknown option/);
});

test('lists open notes grouped by page, as text or JSON', async () => {
  const { code, text } = await capture(['list', '--file', file]);
  expect(code).toBe(0);
  expect(text).toContain('## /products/abc');
  expect(text).toContain('## /other');
  expect(text).toContain('element: «Prices and hours»');
  expect(text).toContain('  line two');
  const json = JSON.parse((await capture(['--file', file, '--json', '--page', '/other'])).text);
  expect(json).toHaveLength(1);
});

test('marks done, hides it from the open list, shows it with --all, and reopens', async () => {
  expect((await capture(['done', id, '--file', file])).text).toBe(`Resolved: ${id}`);
  expect((await capture(['--file', file, '--page', '/products/abc'])).text).toBe('No comments.');
  expect((await capture(['--file', file, '--all', '--page', '/products/abc'])).text).toContain('RESOLVED');
  expect((await capture(['reopen', id, '--file', file])).text).toBe(`Reopened: ${id}`);
  const missing = await capture(['done', '00000000-0000-4000-8000-000000000000', '--file', file]);
  expect(missing.code).toBe(1);
});

test('schema, help, errors', async () => {
  expect((await capture(['schema'])).text).toContain('CREATE TABLE IF NOT EXISTS review_comments');
  expect((await capture(['--help'])).text).toContain('Usage: review-pins');
  await expect(run(['wat', '--file', file], () => undefined)).rejects.toThrow(/Unknown command/);
  vi.stubEnv('DATABASE_URL', '');
  await expect(run(['list'], () => undefined)).rejects.toThrow(/--file/);
  vi.unstubAllEnvs();
  await expect(run(['done', 'not-a-uuid', '--file', file], () => undefined)).rejects.toThrow();
  await expect(run(['done', '--file', file], () => undefined)).rejects.toThrow(/needs a note id/);
  expect(formatComments([{ ...JSON.parse((await capture(['--file', file, '--json', '--all'])).text)[0], body: 'x\u001b[2Jy' }])).toContain('  x[2Jy');
  expect(formatComments([])).toBe('No comments.');
  expect(version()).toMatch(/^\d+\.\d+\.\d+$/);
});

test('main prints errors and sets the exit code', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  main(['done', 'not-a-uuid', '--file', file]);
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith('review-pins: Invalid id'));
  expect(process.exitCode).toBe(1);
  main(['--version']);
  expect(log).toHaveBeenCalledWith(version());
  process.exitCode = 0;
  error.mockRestore(); log.mockRestore();
});
