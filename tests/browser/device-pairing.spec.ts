import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
  await page.goto('/admin');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('fixture-device-test');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Pair a tablet' })).toBeVisible();
}

test('signs in, pairs once, binds tablet and admin mutations to the owner, then revokes access', async ({ browser, page, baseURL }) => {
  await signIn(page, 'alice@example.test');
  await page.getByRole('button', { name: 'Generate pairing code' }).click();
  const output = page.locator('output');
  await expect(output).toHaveText(/^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$/);
  const code = await output.innerText();

  const tablet = await browser.newContext({ baseURL });
  const other = await browser.newContext({ baseURL });
  const bob = await browser.newContext({ baseURL });
  try {
    const screen = await tablet.newPage();
    await screen.goto('/');
    expect((await tablet.request.get('/api/bootstrap')).status()).toBe(401);
    await screen.getByRole('button', { name: 'Pair tablet' }).click();
    const dialog = screen.getByRole('dialog', { name: 'Tablet pairing' });
    await dialog.getByLabel('Pairing code').fill(code);
    await dialog.getByLabel('Tablet name').fill('Fixture Galaxy Tab');
    await dialog.getByRole('button', { name: 'Pair', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('Paired as Fixture Galaxy Tab.');
    const cookie = (await tablet.cookies()).find((item) => item.name === 'studydeck_device');
    expect(cookie).toMatchObject({ httpOnly: true, path: '/api', sameSite: 'Strict' });
    expect(await screen.evaluate(() => localStorage.length)).toBe(0);
    const bootstrap = await tablet.request.get('/api/bootstrap');
    expect(bootstrap.ok()).toBe(true);
    expect(bootstrap.headers()['cache-control']).toContain('no-store');
    const session = await bootstrap.json();
    const sample = await tablet.request.get('/api/network/download');
    expect(sample.status()).toBe(200);
    expect(sample.headers()['cache-control']).toContain('no-store');
    expect((await sample.body()).length).toBe(524288);
    expect((await tablet.request.get('/api/network/download')).status()).toBe(429);
    expect((await other.request.get('/api/network/download')).status()).toBe(401);
    expect((await other.request.get('/api/environment?lat=1&lon=1')).status()).toBe(401);
    expect((await tablet.request.get('/api/environment?lat=91&lon=1')).status()).toBe(400);
    expect(session.ownerId).toBe('aaaaaaaa-0000-4000-8000-000000000001');
    expect(session.snapshot.subjects).toHaveLength(9);
    expect(session.snapshot.topics).toHaveLength(52);
    expect(session.syncCursor).toBe('0');

    const replay = await other.request.post('/api/device/pair', { data: { code, label: 'Replay' } });
    expect(replay.status()).toBe(400);
    expect((await replay.json()).error.code).toBe('INVALID_CODE');
    expect((await tablet.request.post('/api/device/logout', { data: {} })).status()).toBe(403);
    expect((await tablet.request.get('/api/bootstrap')).status()).toBe(200);

    const secondAdmin = await bob.newPage();
    await signIn(secondAdmin, 'bob@example.test');
    await expect(secondAdmin.getByRole('heading', { name: 'Fixture Galaxy Tab' })).toHaveCount(0);
    const bobFormToken = await secondAdmin.locator('input[name="csrf"]').first().inputValue();
    const forbiddenRename = await bob.request.post('/admin', {
      form: { action: 'rename', csrf: bobFormToken, deviceId: session.deviceId, label: 'Wrong owner' },
      headers: { Origin: baseURL! },
    });
    expect(forbiddenRename.status()).toBe(404);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Fixture Galaxy Tab' })).toBeVisible();
    await page.getByLabel('Tablet name').fill('Renamed tablet');
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByRole('heading', { name: 'Renamed tablet' })).toBeVisible();
    await page.getByText('Revoke access', { exact: true }).click();
    await page.getByRole('button', { name: 'Revoke tablet' }).click();
    await expect(page.getByText(/^Revoked · Last seen/)).toBeVisible();
    expect((await tablet.request.get('/api/bootstrap')).status()).toBe(401);
    expect((await tablet.cookies()).some((item) => item.name === 'studydeck_device')).toBe(false);
  } finally {
    await Promise.all([tablet.close(), other.close(), bob.close()]);
  }
});

test('the gateway validates request bodies, origin and admin form requests', async ({ page, request, baseURL }) => {
  const wrongOrigin = await request.post('/api/device/pair', {
    headers: { Origin: 'https://untrusted.invalid' }, data: { code: '1234-0000-0000-ABCD' },
  });
  expect(wrongOrigin.status()).toBe(403);
  expect((await request.post('/api/device/pair', { data: { code: '123' } })).status()).toBe(400);
  expect((await request.post('/api/device/pair', { data: { code: 'a'.repeat(3000) } })).status()).toBe(413);
  const deniedForm = await page.request.post('/admin', {
    form: { action: 'login', email: 'alice@example.test', password: 'fixture-device-test' },
    headers: { Origin: baseURL! },
  });
  expect(deniedForm.status()).toBe(403);
});
