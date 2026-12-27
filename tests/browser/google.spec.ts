import { expect, test } from '@playwright/test';

test('separate consent on laptop, paired reads and disconnect on tablet', async ({ page, browser, baseURL }) => {
  expect((await page.request.get('/api/google/drive')).status()).toBe(401);
  await page.goto('/admin');
  await page.getByLabel('Email').fill('bob@example.test');
  await page.getByLabel('Password').fill('fixture-device-test');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Google Calendar .*Disconnected/)).toBeVisible();
  await page.route('https://accounts.google.com/**', route => {
    const params = new URL(route.request().url()).searchParams;
    const redirect = new URL(params.get('redirect_uri')!);
    redirect.searchParams.set('code', params.get('scope')!.includes('calendar') ? 'calendar' : 'drive');
    redirect.searchParams.set('state', params.get('state')!);
    return route.fulfill({ contentType: 'text/html', body: '<a href="' + redirect.href + '">Allow</a>' });
  });
  for (const service of ['Calendar', 'Drive']) {
    const form = page.getByRole('button', { name: 'Connect ' + service, exact: true }).locator('..');
    const csrf = await form.locator('input[name=csrf]').inputValue();
    const consent = await page.request.post('/admin', {
      headers: { Origin: baseURL! }, maxRedirects: 0,
      form: { action: 'connect-' + service.toLowerCase(), csrf },
    });
    expect(consent.status()).toBe(303);
    await page.goto(consent.headers().location);
    await page.getByRole('link', { name: 'Allow' }).click();
    await expect(page.getByRole('button', { name: 'Disconnect ' + service })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Generate pairing code' }).click();
  const code = await page.locator('output').innerText();
  const screen = await browser.newPage({ baseURL, viewport: { width: 1024, height: 479 } });
  try {
    await screen.goto('/');
    await screen.getByRole('button', { name: 'Pair tablet' }).click();
    const dialog = screen.getByRole('dialog', { name: 'Tablet pairing' });
    await dialog.getByLabel('Pairing code').fill(code);
    await dialog.getByLabel('Tablet name').fill('Google browser test');
    await dialog.getByRole('button', { name: 'Pair', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Paired as');
    await screen.goto('/#calendar');
    await expect(screen.getByText('Study <event>', { exact: true })).toBeVisible();
    await screen.goto('/#drive');
    await expect(screen.getByText('Study guide.pdf', { exact: true })).toBeVisible();
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Disconnect Drive' }).click();
    await screen.getByRole('button', { name: 'Refresh', exact: true }).first().click();
    await expect(screen.getByText('Study guide.pdf')).toHaveCount(0);
    await expect(screen.locator('#work-drive')).toContainText('Connect in laptop Admin');
    await page.getByRole('button', { name: 'Disconnect Calendar' }).click();
  } finally {
    await screen.close();
  }
});
