import { expect, test } from '@playwright/test';

test('the tablet page links a standalone manifest with icons and an install worker', async ({ context, page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('script[src*="workspace.js"]')).toHaveAttribute('src', /\/tablet\/workspace\.js\?v=[a-f0-9]{10}$/);
  await expect(page.locator('link[rel="stylesheet"]')).toHaveAttribute('href', /\/tablet\/deck\.css\?v=[a-f0-9]{10}$/);
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/manifest+json');
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: 'StudyDeck',
    display: 'standalone',
    start_url: '/tablet/index.html',
    scope: '/tablet/',
  });
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(['192x192', '512x512']);
  for (const icon of manifest.icons) {
    const file = await request.get(icon.src);
    expect(file.headers()['content-type']).toContain('image/png');
    const bytes = await file.body();
    const declaredWidth = Number(icon.sizes.split('x')[0]);
    expect(bytes.readUInt32BE(16)).toBe(declaredWidth);
    expect(bytes.readUInt32BE(20)).toBe(declaredWidth);
  }
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/tablet\/sw\.js$/);
  await context.setOffline(true);
  await page.goto('/tablet/index.html');
  await expect(page.getByRole('heading', { name: 'StudyDeck is offline' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'StudyDeck', exact: true })).toBeVisible();
});
