import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readStore = file => JSON.parse(readFileSync(file, 'utf8')).comments;

async function newPage(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    // The example app has no favicon: that 404 is not the widget's.
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return { context, page, errors };
}

/** A real finger drag through the DevTools protocol (mobile emulation turns mouse input into touch). */
async function touchDrag(page, from, to, steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  const point = (x, y) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.x, from.y) });
  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps, y = from.y + ((to.y - from.y) * step) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x, y) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function pin(page, target, text, { tap = false } = {}) {
  await page.getByRole('button', { name: /\+\s*Comment/ }).click();
  await page.getByRole('status').filter({ hasText: 'Tap or click the element' }).waitFor();
  const box = await target.boundingBox();
  const point = { x: box.x + box.width * 0.25, y: box.y + box.height / 2 };
  if (tap) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  const dialog = page.getByRole('dialog', { name: 'New comment' });
  await dialog.getByLabel('Comment').fill(text);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.waitFor({ state: 'detached' });
}

export const scenarios = {
  async 'desktop: pin, persist, list, resolve, reopen'({ browser, base, storeFile }) {
    const { context, page, errors } = await newPage(browser);
    await page.goto(base);
    await pin(page, page.getByRole('heading', { name: 'Island boat tours' }), 'Hero title should be bigger');
    const pinButton = page.getByRole('button', { name: 'Comment 1: Hero title should be bigger' });
    await pinButton.waitFor();
    const [saved] = readStore(storeFile);
    assert.equal(saved.pagePath, '/');
    assert.equal(saved.selector, '#hero-title');
    assert.equal(saved.device, 'desktop');
    assert.equal(saved.viewportWidth, 1280);
    assert.ok(saved.xRatio > 0.2 && saved.xRatio < 0.3, `xRatio ${saved.xRatio}`);

    // The pin sits on the element and survives a reload.
    await page.reload();
    await pinButton.waitFor();
    const heading = await page.getByRole('heading', { name: 'Island boat tours' }).boundingBox();
    const pinBox = await pinButton.boundingBox();
    const centre = { x: pinBox.x + pinBox.width / 2, y: pinBox.y + pinBox.height / 2 };
    assert.ok(Math.abs(centre.x - (heading.x + heading.width * saved.xRatio)) < 2, 'pin x on the element');
    assert.ok(centre.y >= heading.y && centre.y <= heading.y + heading.height, 'pin y on the element');

    await page.getByRole('button', { name: /^Comments\s*1$/ }).click();
    if (process.env.E2E_SCREENSHOTS) await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/desktop.png` });
    await page.getByRole('dialog', { name: 'Comments on this page' }).getByRole('button', { name: 'Hero title should be bigger' }).click();
    await page.getByRole('button', { name: 'Mark as resolved' }).click();
    await page.getByRole('button', { name: 'Reopen' }).waitFor();
    assert.equal(readStore(storeFile)[0].status, 'DONE');
    await page.getByRole('button', { name: 'Reopen' }).click();
    await page.getByRole('button', { name: 'Mark as resolved' }).waitFor();
    assert.equal(readStore(storeFile)[0].status, 'OPEN');
    await page.getByRole('button', { name: 'Close' }).click();

    // The toolbar is dragged by its handle with the mouse.
    const handle = page.getByRole('img', { name: 'Drag to move the toolbar' });
    const start = await handle.boundingBox();
    await page.mouse.move(start.x + 10, start.y + 10);
    await page.mouse.down();
    await page.mouse.move(start.x - 500, start.y - 400, { steps: 10 });
    await page.mouse.up();
    const moved = await handle.boundingBox();
    assert.ok(moved.x < start.x - 400 && moved.y < start.y - 300, `toolbar moved: ${JSON.stringify({ start, moved })}`);
    assert.deepEqual(errors, [], errors.join('\n'));
    await context.close();
  },

  async 'picking does not trigger the site (form submit, links)'({ browser, base }) {
    const { context, page } = await newPage(browser);
    await page.goto(base);
    await page.getByRole('button', { name: /\+\s*Comment/ }).click();
    await page.getByRole('button', { name: 'Request a seat' }).click({ force: true });
    await page.getByRole('dialog', { name: 'New comment' }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(new URL(page.url()).search, '');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'New comment' }).waitFor({ state: 'detached' });
    await context.close();
  },

  async 'client-side navigation loads the notes of the new page'({ browser, base }) {
    const { context, page } = await newPage(browser);
    await page.goto(base);
    await page.getByRole('button', { name: /Comment 1:/ }).waitFor();
    await page.getByRole('link', { name: 'About' }).click();
    await page.getByRole('heading', { name: 'About us' }).waitFor();
    await page.getByRole('button', { name: /Comment 1:/ }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: /^Comments\s*0$/ }).waitFor();
    await page.getByRole('link', { name: 'Home' }).click();
    await page.getByRole('button', { name: /Comment 1:/ }).waitFor();
    await context.close();
  },

  async 'phone: tap to pin, stored as mobile; bubble can be dragged'({ browser, base, storeFile }) {
    const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await page.goto(`${base}/about`);
    await pin(page, page.getByText('Family business since 1987.'), 'Add opening hours', { tap: true });
    if (process.env.E2E_SCREENSHOTS) {
      await page.getByRole('button', { name: 'Comment 1: Add opening hours' }).tap();
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOTS}/phone.png` });
      await page.getByRole('button', { name: 'Close' }).tap();
    }
    const saved = readStore(storeFile).find(item => item.body === 'Add opening hours');
    assert.equal(saved.device, 'mobile');
    assert.equal(saved.pagePath, '/about');
    await page.getByRole('button', { name: 'Hide comments and show the full site' }).click();
    const bubble = page.getByRole('button', { name: /Show comments \(1 open\)/ });
    const before = await bubble.boundingBox();
    await touchDrag(page, { x: before.x + 20, y: before.y + 20 }, { x: before.x - 150, y: before.y - 300 });
    await page.getByRole('button', { name: /Show comments \(1 open\)/ }).waitFor();
    const after = await bubble.boundingBox();
    assert.ok(after.y < before.y - 200, `bubble moved up: ${JSON.stringify({ before, after })}`);
    await page.reload();
    const restored = await page.getByRole('button', { name: /Show comments/ }).boundingBox();
    assert.ok(Math.abs(restored.y - after.y) < 2, 'position remembered');
    assert.deepEqual(errors, [], errors.join('\n'));
    await context.close();
  },

  async 'stays usable above a sheet that makes the rest of the page inert'({ browser, base }) {
    const { context, page } = await newPage(browser);
    await page.goto(`${base}/sheet`);
    await page.getByRole('button', { name: 'Open sheet' }).click();
    await page.getByRole('dialog', { name: 'Booking' }).waitFor();
    await pin(page, page.getByRole('heading', { name: 'Your booking' }), 'Sheet title too close to the edge');
    await page.getByRole('button', { name: /Comment 1: Sheet title/ }).waitFor();
    await page.getByRole('button', { name: /\+\s*Comment/ }).click();
    await page.keyboard.press('Escape');
    assert.ok(await page.getByRole('dialog', { name: 'Booking' }).isVisible(), 'Escape closed only the review overlay');
    await context.close();
  },

  async 'API refuses foreign origins and bad input'({ base }) {
    const body = JSON.stringify({ pagePath: '/', selector: 'h1', xRatio: 0.5, yRatio: 0.5, viewportWidth: 1280, viewportHeight: 800, body: 'x' });
    const foreign = await fetch(`${base}/api/review-comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body });
    assert.equal(foreign.status, 403);
    const invalid = await fetch(`${base}/api/review-comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ body: 'x' }) });
    assert.equal(invalid.status, 422);
    const list = await fetch(`${base}/api/review-comments?path=/`);
    assert.equal(list.headers.get('cache-control'), 'no-store');
  },
};
