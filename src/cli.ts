// review-pins CLI: read and resolve notes from a JSON file store or PostgreSQL.
import { readFileSync } from 'node:fs';
import type { ReviewComment, ReviewStore } from './core/types';
import { LIMITS, parseStatusChange, ReviewValidationError, stripControls } from './core/validate';
import { createFileStore } from './stores/file';
import { createPostgresStore, POSTGRES_SCHEMA } from './stores/postgres';

const USAGE = `Usage: review-pins <command> [options]

Commands:
  list              Open notes grouped by page (default command)
  done <id>         Mark a note as resolved
  reopen <id>       Reopen a note
  schema            Print the PostgreSQL schema

Options:
  --file <path>          JSON file store (as used with createFileStore)
  --database-url <url>   PostgreSQL connection (prefer $DATABASE_URL: options show up in ps/history); needs "pg"
  --all                  Include resolved notes
  --page <path>          Only notes of this page
  --json                 Machine-readable output
  -h, --help             Show this help
`;

interface Options { command: string; id?: string; file?: string; databaseUrl?: string; all: boolean; page?: string; json: boolean; help: boolean }

export function parseArgs(argv: readonly string[]): Options {
  const options: Options = { command: 'list', all: false, json: false, help: false };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    const value = () => {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      index += 1;
      return next;
    };
    if (arg === '--file') options.file = value();
    else if (arg === '--database-url') options.databaseUrl = value();
    else if (arg === '--page') options.page = value();
    else if (arg === '--all') options.all = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional[0]) options.command = positional[0];
  options.id = positional[1];
  return options;
}

export function formatComments(input: readonly ReviewComment[]): string {
  if (!input.length) return 'No comments.';
  const clean = (value: string) => stripControls(value);
  const comments = input.map(item => ({ ...item, body: clean(item.body), elementText: clean(item.elementText), author: clean(item.author), selector: clean(item.selector), pagePath: clean(item.pagePath) }));
  const lines: string[] = [];
  let page = '';
  comments.forEach(comment => {
    if (comment.pagePath !== page) { page = comment.pagePath; lines.push('', `## ${page}`); }
    const who = comment.author ? ` · ${comment.author}` : '';
    const state = comment.status === 'DONE' ? ' · RESOLVED' : '';
    lines.push('', `- [${comment.device} ${comment.viewportWidth}×${comment.viewportHeight}]${who} · ${comment.createdAt}${state}`);
    lines.push(`  id: ${comment.id}`);
    if (comment.elementText) lines.push(`  element: «${comment.elementText}»`);
    lines.push(`  selector: ${comment.selector}`);
    lines.push(`  ${comment.body.replace(/\n/g, '\n  ')}`);
  });
  return lines.join('\n').trimStart();
}

async function openStore(options: Options): Promise<{ store: ReviewStore; close: () => Promise<void> }> {
  if (options.file) return { store: createFileStore(options.file), close: async () => undefined };
  const url = options.databaseUrl ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Pass --file <path> or --database-url <url> (or set DATABASE_URL).');
  let Pool: typeof import('pg').Pool;
  try {
    const pg = await import('pg');
    Pool = (pg.default ?? pg).Pool;
  } catch { throw new Error('PostgreSQL needs the "pg" package: npm install pg'); }
  const pool = new Pool({ connectionString: url, max: 1 });
  return { store: createPostgresStore(pool), close: () => pool.end() };
}

export async function run(argv: readonly string[], out: (line: string) => void = console.log): Promise<number> {
  const options = parseArgs(argv);
  if (options.help) { out(USAGE); return 0; }
  if (options.command === 'schema') { out(POSTGRES_SCHEMA.trimEnd()); return 0; }
  if (!['list', 'done', 'reopen'].includes(options.command)) throw new Error(`Unknown command ${options.command}\n\n${USAGE}`);
  const { store, close } = await openStore(options);
  try {
    if (options.command === 'list') {
      const comments = await store.list({ ...(options.all ? {} : { status: 'OPEN' as const }), ...(options.page ? { pagePath: options.page } : {}) });
      out(options.json ? JSON.stringify(comments, null, 2) : formatComments(comments));
      if (comments.length >= LIMITS.maxResults) console.error(`review-pins: showing the first ${LIMITS.maxResults} notes; filter with --page to see the rest.`);
      return 0;
    }
    if (!options.id) throw new Error(`${options.command} needs a note id, e.g. review-pins ${options.command} <id>`);
    const { id, status } = parseStatusChange({ id: options.id ?? '', status: options.command === 'done' ? 'DONE' : 'OPEN' });
    const updated = await store.setStatus(id, status);
    if (!updated) { out(`Comment not found: ${id}`); return 1; }
    out(`${status === 'DONE' ? 'Resolved' : 'Reopened'}: ${updated.id}`);
    return 0;
  } finally { await close(); }
}

export function version(): string {
  try { return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version; }
  catch { return 'unknown'; }
}

export function main(argv: readonly string[]): void {
  if (argv[0] === '--version' || argv[0] === '-v') { console.log(version()); return; }
  run(argv)
    .then(code => { process.exitCode = code; })
    .catch((error: unknown) => {
      const message = error instanceof ReviewValidationError ? `Invalid ${error.field}` : error instanceof Error ? error.message : String(error);
      console.error(`review-pins: ${message}`);
      process.exitCode = 1;
    });
}
