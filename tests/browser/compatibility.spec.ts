import { expect, test } from '@playwright/test';
import http from 'node:http';

const diagnostics = '/tablet/compatibility.html';

test('Next serves the static tablet entry and same-origin diagnostics', async ({ page, request }) => {
  const errors: string[] = [];
  const urls: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (req) => urls.push(req.url()));

  const entry = await request.get('/', { maxRedirects: 0 });
  expect(entry.status()).toBe(307);
  expect(entry.headers().location).toBe('/tablet/index.html');
  const shell = await page.goto('/');
  expect(shell?.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(shell?.headers()['x-content-type-options']).toBe('nosniff');
  await expect(page.getByRole('heading', { name: 'StudyDeck', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Manage Data' }).click();
  await page.getByRole('link', { name: 'Open compatibility checks' }).click();
  await expect(page.locator('#indexeddb')).toHaveAttribute('data-state', 'pass');
  await expect(page.locator('#local-storage')).toHaveAttribute('data-state', 'pass');
  await expect(page.locator('#json-xhr')).toHaveAttribute('data-state', 'pass');
  await expect(page.locator('#binary-xhr')).toHaveAttribute('data-state', 'pass');
  await expect(page.locator('#report')).toHaveValue(/Browser: .*\nViewport: .*\nPixel ratio: .*\nReady after navigation: \d+ ms/);
  expect(errors).toEqual([]);
  expect(urls.every((url) => {
    const target = new URL(url);
    return target.origin === new URL(page.url()).origin && !target.pathname.startsWith('/_next');
  })).toBe(true);
  const health = await request.get('/api/health');
  expect(await health.json()).toEqual({ ok: true });
  expect(health.headers()['cache-control']).toBe('no-store');
  const crossOrigin = await request.get('/api/health', { headers: { Origin: 'http://untrusted.invalid' } });
  expect(crossOrigin.status()).toBe(403);
  const forgedHost = await new Promise<number | undefined>((resolve, reject) => {
    http.get(new URL('/api/health', page.url()), { headers: { Host: 'untrusted.invalid' } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  expect(forgedHost).toBe(403);
});

test('committed diagnostic records survive reload and can be deleted', async ({ page }) => {
  await page.goto(diagnostics);
  const idb = page.locator('#indexeddb-record');
  const local = page.locator('#local-record');
  await page.getByRole('button', { name: 'Save test records' }).click();
  await expect(idb).toHaveText(/^Saved at /);
  await expect(local).toHaveText(/^Saved at /);
  const idbTimestamp = (await idb.textContent())?.slice('Saved at '.length);
  const localTimestamp = (await local.textContent())?.slice('Saved at '.length);

  await page.reload();
  await expect(idb).toHaveText(`Found on page load (saved at ${idbTimestamp})`);
  await expect(local).toHaveText(`Found on page load (saved at ${localTimestamp})`);
  await page.getByRole('button', { name: 'Delete test records' }).click();
  await expect(idb).toHaveText('Deleted');
  await expect(local).toHaveText('Deleted');
  await page.reload();
  await expect(idb).toHaveText('No test record found on page load');
  await expect(local).toHaveText('No test record found on page load');
});

test('localStorage fallback works when IndexedDB is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    Object.defineProperty(window, 'webkitIndexedDB', { value: undefined });
  });
  await page.goto(diagnostics);
  await expect(page.locator('#storage-mode')).toHaveText('localStorage fallback candidate');
  await page.getByRole('button', { name: 'Save test records' }).click();
  await expect(page.locator('#local-record')).toHaveText(/^Saved at /);
  await page.reload();
  await expect(page.locator('#local-record')).toHaveText(/^Found on page load/);
});

test('a storage quota exception is visible and leaves network checks usable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    Object.defineProperty(window, 'webkitIndexedDB', { value: undefined });
    Storage.prototype.setItem = () => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  await page.goto(diagnostics);
  await expect(page.locator('#local-storage')).toContainText('storage quota exceeded');
  await expect(page.locator('#storage-mode')).toContainText('Online-only required');
  await expect(page.getByRole('button', { name: 'Save test records' })).toBeDisabled();
  await expect(page.locator('#json-xhr')).toHaveAttribute('data-state', 'pass');
});

test('swipes, buttons, timer and audio work using the diagnostic shell', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 480 });
  await page.goto(diagnostics);
  const area = page.locator('#swipe-area');
  const session = await page.context().newCDPSession(page);
  const box = (await area.boundingBox())!;
  const y = Math.round(box.y + box.height / 2);
  const left = Math.round(box.x + 35);
  const right = Math.round(box.x + box.width - 35);

  async function swipe(start: number, end: number) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start, y }] });
    for (let step = 1; step <= 5; step += 1) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: start + (end - start) * step / 5, y }],
      });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  await swipe(right, left);
  await expect(page.locator('#swipe-second')).toBeVisible();
  await swipe(left, right);
  await expect(page.locator('#swipe-first')).toBeVisible();
  await expect(page.locator('#touch-result')).toHaveAttribute('data-state', 'pass');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('#swipe-second')).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page.locator('#swipe-first')).toBeVisible();
  await page.getByRole('button', { name: 'Start 5-second timer' }).click();
  await expect(page.locator('#timer-result')).toHaveAttribute('data-state', 'pass', { timeout: 8000 });
  await page.getByRole('button', { name: 'Play test tone' }).click();
  await expect(page.getByRole('button', { name: 'I heard it' })).toBeEnabled();
  await expect(page.locator('#audio-result')).toContainText('Playback finished.');
});

for (const viewport of [
  { width: 1024, height: 479 }, { width: 1024, height: 600 }, { width: 800, height: 480 },
  { width: 640, height: 360 }, { width: 360, height: 640 },
]) {
  test(`the tablet pages fit ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const path of ['/', diagnostics]) {
      await page.goto(path);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(viewport.width);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const controls = page.getByRole('button').or(page.getByRole('link'));
      for (const control of await controls.all()) {
        expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
  });
}
