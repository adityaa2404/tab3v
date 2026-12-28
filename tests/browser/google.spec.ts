import { expect, test } from '@playwright/test';

test('separate consent on laptop, paired reads and disconnect on tablet', async ({ page, browser, baseURL }) => {
  expect((await page.request.get('/api/google/drive')).status()).toBe(401);
  expect((await page.request.get('/api/google/tasks')).status()).toBe(401);
  await page.goto('/admin');
  await page.getByLabel('Email').fill('bob@example.test');
  await page.getByLabel('Password').fill('fixture-device-test');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Google Calendar .*Disconnected/)).toBeVisible();
  await page.route('https://accounts.google.com/**', route => {
    const params = new URL(route.request().url()).searchParams;
    const redirect = new URL(params.get('redirect_uri')!);
    const scope = params.get('scope') || '';
    redirect.searchParams.set('code', scope.includes('calendar') ? 'calendar' : scope.includes('tasks.readonly') ? 'tasks' : 'drive');
    redirect.searchParams.set('state', params.get('state')!);
    return route.fulfill({ contentType: 'text/html', body: '<a href="' + redirect.href + '">Allow</a>' });
  });
  for (const service of ['Calendar', 'Drive', 'Tasks']) {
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
    await screen.clock.setFixedTime(new Date('2026-12-28T10:00:00+05:30'));
    await screen.goto('/');
    await screen.getByRole('button', { name: 'Pair tablet' }).click();
    const dialog = screen.getByRole('dialog', { name: 'Tablet pairing' });
    await dialog.getByLabel('Pairing code').fill(code);
    await dialog.getByLabel('Tablet name').fill('Google browser test');
    await dialog.getByRole('button', { name: 'Pair', exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText('Paired as');
    let calendarReads = 0;
    screen.on('request', request => {
      if (new URL(request.url()).pathname === '/api/google/calendar') calendarReads++;
    });
    await screen.goto('/#calendar');
    const calendar = screen.locator('#work-calendar');
    const today = calendar.getByRole('button', { name: '2026-12-28' });
    const event = calendar.getByText('Study <event>', { exact: true });
    await expect(calendar.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(today).toHaveAttribute('aria-current', 'date');
    await expect(today).toHaveCSS('background-image', /radial-gradient.*rgb\(74, 222, 128\)/);
    await expect(event).toBeVisible();
    await calendar.getByRole('button', { name: '2026-12-29' }).click();
    await expect(event).toHaveCount(0);
    await expect(today).toHaveAttribute('aria-current', 'date');
    await today.click();
    await expect(event).toBeVisible();
    expect(calendarReads).toBe(1);
    await calendar.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(event).toBeVisible();
    await expect.poll(() => calendarReads).toBe(2);
    await calendar.getByRole('button', { name: 'Next month', exact: true }).click();
    await expect(calendar.getByRole('heading', { name: '2027-01', exact: true })).toBeVisible();
    await calendar.getByRole('button', { name: 'Previous month', exact: true }).click();
    await expect(calendar.getByRole('heading', { name: '2026-12', exact: true })).toBeVisible();
    await calendar.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(event).toBeVisible();
    await screen.goto('/#tasks');
    const tasks = screen.locator('#work-tasks');
    await tasks.getByRole('button', { name: 'Google Tasks', exact: true }).click();
    await expect(tasks.locator('.work-row').first()).toContainText('Solve <problems>');
    await expect(tasks.locator('.work-row').first()).toContainText('Due 2026-12-30');
    await expect(tasks.locator('.work-row').last()).toContainText('Completed');
    await expect(tasks.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Disconnect Tasks' }).click();
    await tasks.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(tasks).toContainText('Connect in laptop Admin');
    await expect(tasks.getByText('Solve <problems>')).toHaveCount(0);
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
