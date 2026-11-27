// End-to-end check of the published package: pack it, install the tarball in a fresh copy of examples/next,
// run `next dev` and drive the widget in a real Chrome (desktop and phone). Run with `npm run test:e2e`.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { scenarios } from './scenarios.mjs';

const root = new URL('..', import.meta.url).pathname;
const PORT = Number(process.env.E2E_PORT ?? 3917);
const BASE = `http://localhost:${PORT}`;
const CHROME_PATHS = [
  process.env.REVIEW_PINS_BROWSER,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);

const sh = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

function prepareApp() {
  sh('npm', ['run', 'build'], root);
  const work = mkdtempSync(join(tmpdir(), 'review-pins-e2e-'));
  const tarball = join(work, sh('npm', ['pack', '--pack-destination', work, '--silent'], root).trim().split('\n').pop());
  const app = join(work, 'app');
  cpSync(join(root, 'examples/next'), app, { recursive: true, filter: source => !/node_modules|\.next|\.review-pins/.test(source) });
  const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  writeFileSync(join(app, 'package.json'), JSON.stringify({ ...manifest, dependencies: { ...manifest.dependencies, 'review-pins': `file:${tarball}` } }, null, 2));
  sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], app);
  // A production build type-checks the app against the published .d.ts files and bundles the client entry.
  sh('npx', ['next', 'build'], app);
  console.log('✓ example app type-checks and builds against the packed tarball');
  return { work, app };
}

async function startServer(app) {
  const server = spawn('npx', ['next', 'dev', '--port', String(PORT)], { cwd: app, env: { ...process.env, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  server.stdout.on('data', chunk => { log += chunk; });
  server.stderr.on('data', chunk => { log += chunk; });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(BASE)).ok) return { server, log: () => log }; } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  process.kill(-server.pid);
  throw new Error(`next dev did not start:\n${log}`);
}

async function main() {
  const executablePath = CHROME_PATHS.find(path => existsSync(path));
  if (!executablePath) throw new Error('Chrome not found: set REVIEW_PINS_BROWSER to a Chrome/Chromium executable');
  const { work, app } = prepareApp();
  const { server, log } = await startServer(app);
  const browser = await chromium.launch({ executablePath, headless: true });
  let failed = 0;
  try {
    for (const [name, scenario] of Object.entries(scenarios)) {
      try {
        await scenario({ browser, base: BASE, storeFile: join(app, '.review-pins/comments.json') });
        console.log(`✓ ${name}`);
      } catch (error) {
        failed += 1;
        console.error(`✗ ${name}\n  ${error instanceof Error ? error.stack : error}`);
      }
    }
  } finally {
    await browser.close();
    const exited = new Promise(resolve => server.once('exit', resolve));
    process.kill(-server.pid);
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
    if (failed) console.error(`\nnext dev output:\n${log().slice(-4000)}`);
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(`\n${Object.keys(scenarios).length - failed}/${Object.keys(scenarios).length} e2e scenarios passed`);
  if (failed) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
