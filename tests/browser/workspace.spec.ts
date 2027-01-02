import { expect, test, type Page } from '@playwright/test';

function controls(page: Page) {
  const dialog = page.locator('#work-editor');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click();
  async function panel(id: string) {
    await page.evaluate(hash => { location.hash = hash; }, id);
    const area = id === 'timer' || id === 'pomodoro' ? '#timer-tools' : '#work-' + id;
    await expect(page.locator(area + ' button:visible').first()).toBeVisible();
  }
  async function save() {
    await dialog.locator('[type=submit]').click();
    await expect(dialog).toBeHidden({ timeout: 2500 });
  }
  return { dialog, click, panel, save };
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error; });
  await page.setViewportSize({ width: 1024, height: 479 });
});

test('M3 localStorage fallback saves without affecting other keys', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    Object.defineProperty(window, 'webkitIndexedDB', { value: undefined });
    localStorage.setItem('another-app', 'original');
  });
  const { click, dialog, save } = controls(page);
  await page.goto('/');
  await expect(page.locator('#work-local-state')).toContainText('localStorage');
  await click('Quick Start Free Timer');
  await save();
  await click('Pause');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('another-app'))).toBe('original');
  await expect(dialog).toBeHidden();
});

test('workspace fits the tablet in landscape and portrait', async ({ page }) => {
  const { panel } = controls(page);
  await page.goto('/');
  for (const [width, height] of [[1024,479], [800,480], [479,1024], [360,640]]) {
    await page.setViewportSize({ width, height });
    for (const id of ['dashboard','study','pomodoro','timer','subjects','tasks','calendar','drive']) {
      await panel(id);
      if (id === 'calendar') await page.getByRole('button', { name: 'Month', exact: true }).click();
      const view = page.locator('#deck-view');
      expect.soft(await view.evaluate(el => el.scrollWidth - el.clientWidth), id + ' at ' + width).toBeLessThanOrEqual(1);
      if (width === 1024 && process.env.STUDYDECK_CAPTURE) {
        await page.screenshot({ path: 'test-results/' + id + '.png' });
      }
    }
  }
});

test('M3–4 subject and topic persist, tracked Pomodoro resumes after reload and saves once', async ({ page }) => {
  const { click, panel, dialog, save } = controls(page);
  await page.goto('/#subjects');
  await click('Add subject');
  await dialog.getByLabel('Subject name').fill('Compilers');
  await save();
  await click('Add topic');
  await dialog.getByLabel('Topic name').fill('Parsing');
  await save();
  await page.reload();
  await page.getByRole('button', { name: /Compilers/ }).click();
  await expect(page.getByText('Parsing', { exact: true })).toBeVisible();
  await click('Start Focus');
  await dialog.getByLabel('Topic', { exact: true }).selectOption({ label: 'Parsing' });
  await save();
  await click('Pause');
  await page.reload();
  await click('Resume');
  await click('Stop & Save');
  await click('History');
  await expect(page.locator('#work-study')).toContainText('Compilers');
  await expect(page.locator('#work-study')).toContainText('Parsing');
  await panel('timer');
  await click('Start');
  await save();
  await click('Lap');
  await expect(page.getByText('Lap 1', { exact: true })).toBeVisible();
  await click('Stop & Save');
});

test('M5 task creation, completion, search, archive and restore survive reload', async ({ page }) => {
  const { click, dialog, save } = controls(page);
  await page.goto('/#tasks');
  await click('Inbox');
  await click('Add task');
  await dialog.getByLabel('Task title').fill('Read chapter');
  await save();
  await page.reload();
  await click('Inbox');
  await click('Edit');
  await dialog.getByLabel('Task title').fill('Read chapter 2');
  await save();
  await click('Complete');
  await click('Completed');
  await expect(page.getByText('Read chapter 2')).toBeVisible();
  await click('Archive');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await click('Archived');
  await click('Restore');
  await click('Completed');
  await page.getByLabel('Search tasks').fill('chapter');
  await click('Search');
  await expect(page.getByText('Read chapter 2')).toBeVisible();
});

test('M6–7 saves calendar drafts and resource notes and exports real JSON', async ({ page }) => {
  const { click, dialog, panel, save } = controls(page);
  await page.goto('/#calendar');
  await click('New draft');
  await dialog.getByLabel('Event title').fill('Oral exam');
  await save();
  await click('Day');
  await expect(page.locator('#work-calendar')).toContainText('Oral exam');
  await panel('drive');
  await click('Add resource');
  await dialog.getByLabel('Resource title').fill('Exam sheet');
  await dialog.getByLabel('Type', { exact: true }).selectOption('note');
  await dialog.getByLabel('Notes').fill('Chapters 4–6');
  await save();
  await page.reload();
  await expect(page.locator('#work-drive')).toContainText('Chapters 4–6');
  await click('Backups');
  const download = page.waitForEvent('download');
  await click('Export JSON');
  const stream = await (await download).createReadStream();
  let json = '';
  for await (const chunk of stream) json += chunk;
  const data = JSON.parse(json);
  expect(Object.values(data.records.drafts)).toMatchObject([{ name: 'Oral exam' }]);
  expect(Object.values(data.records.resources)).toMatchObject([{ name: 'Exam sheet' }]);
  expect(data.outbox).toBeUndefined();
  const restored = await page.context().browser()!.newPage();
  try {
    await restored.goto(new URL('/#drive', page.url()).href);
    const restore = controls(restored);
    await restore.click('Backups');
    await restore.click('Restore from JSON');
    await restore.dialog.getByLabel('Backup JSON').fill(json);
    await restore.click('Preview restore');
    await expect(restore.dialog).toContainText('2 new records');
    await restore.click('Merge new records');
    await expect(restore.dialog).toBeHidden();
    await restore.click('All resources');
    await expect(restored.locator('#work-drive')).toContainText('Chapters 4–6');
    await restore.panel('calendar');
    await expect(restored.locator('#work-calendar')).toContainText('Oral exam');
  } finally {
    await restored.close();
  }
});

test('fullscreen leaves the first tap available and centers the timer and dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/#pomodoro');
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).tap();
  const title = page.locator('#immersive-name');
  const footer = page.locator('#deck-footer');
  await expect(footer.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  await tap('Focus display');
  await expect(title).toHaveText('Pomodoro');
  await expect(title).toBeVisible();
  await expect(footer).toBeHidden();
  await title.tap();
  await tap('Start');
  const dialog = page.locator('#work-editor');
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ label: 'OS' });
  await dialog.locator('[type=submit]').tap();
  await tap('Pause');
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await tap('Resume');
  await tap('Pause');
  await page.getByRole('timer').tap();
  await expect(page.locator('#deck-header')).toBeHidden();
  async function centered(id: string) {
    const bounds = await page.locator(id).boundingBox();
    const view = await page.locator('#deck-view').boundingBox();
    expect(Math.abs(bounds!.y + bounds!.height / 2 - view!.y - view!.height / 2)).toBeLessThan(6);
  }
  await centered('#work-pomodoro');
  await title.tap();
  await tap('History');
  await expect(page).toHaveURL(/#study$/);
  await expect(title).toHaveText('Study Overview');
  await page.goto('/#dashboard');
  if (!(await title.isVisible())) await tap('Fullscreen');
  await expect(title).toHaveText('Dashboard');
  await centered('#work-dashboard');
  await tap('Study Overview');
  await expect(page).toHaveURL(/#study$/);
});

test('Dashboard and Study Overview agree after using timer history and changing filters', async ({ page }) => {
  const { click, dialog, save, panel } = controls(page);
  const now = new Date('2026-12-28T06:00:00Z');
  await page.clock.install({ time: new Date(now.getTime() - 1000) });
  await page.clock.pauseAt(now);
  await page.goto('/#pomodoro');
  for (const subject of ['OS', 'DBMS']) {
    await click('Start');
    await dialog.getByLabel('Subject', { exact: true }).selectOption({ label: subject });
    await dialog.getByLabel('Focus minutes').fill('1');
    await dialog.getByLabel('Ring on completion').uncheck();
    await save();
    await page.clock.fastForward(61000);
    await click('Skip break');
  }
  await panel('timer');
  await click('Start');
  await dialog.getByRole('button', { name: 'Study details', exact: true }).click();
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ label: 'OS' });
  await expect(dialog.getByLabel('Track as study')).toBeChecked();
  await save();
  await page.clock.fastForward(30000);
  await click('Stop & Save');

  await click('Start');
  await dialog.getByLabel('Subject', { exact: true }).selectOption('');
  await expect(dialog.getByLabel('Track as study')).not.toBeChecked();
  await save();
  await page.clock.fastForward(15000);
  await click('Stop & Save');
  await click('History');
  await expect(page.getByLabel('Study mode')).toHaveValue('free');
  await page.getByLabel('Study timeframe').selectOption('week');
  await page.getByLabel('Ranking', { exact: true }).selectOption('topics');

  await panel('dashboard');
  const today = page.locator('#work-dashboard .work-metric').filter({ hasText: 'Study today' });
  await expect(today).toContainText('00:02:30');
  await expect(today).toContainText('2 Pomodoros completed');
  await click('Study Overview');
  const study = page.locator('#work-study');
  await expect(study.getByLabel('Study mode')).toHaveValue('');
  await expect(study.getByLabel('Study timeframe')).toHaveValue('today');
  const metrics = study.locator('.work-study-totals');
  await expect(metrics).toContainText('00:02:30');
  await expect(metrics).toContainText('2 completed');
  const ranking = study.getByRole('heading', { name: 'Top 5 subjects' }).locator('..');
  await expect(ranking.locator('.work-row').nth(0)).toContainText('OS');
  await expect(ranking.locator('.work-row').nth(0)).toContainText('00:01:30');
  await expect(ranking.locator('.work-row').nth(1)).toContainText('DBMS');
  await expect(ranking.locator('.work-row')).toHaveCount(2);

  const utility = study.locator('.work-history .work-row').filter({ hasText: 'Utility timer' });
  await utility.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ label: 'DBMS' });
  await dialog.getByLabel('Track as study').check();
  await save();
  await expect(metrics).toContainText('00:02:45');
  await expect(ranking.locator('.work-row').nth(1)).toContainText('00:01:15');
});

test('Study Overview heatmap and Calendar show daily study time across midnight', async ({ page }) => {
  const { click, dialog, save } = controls(page);
  await page.clock.setFixedTime(new Date('2026-12-27T06:30:00Z'));
  await page.goto('/#study');
  const heatmap = page.locator('.heatmap-wrap');
  await expect(heatmap.getByRole('heading', { name: /Study heatmap/ })).toBeInViewport();
  const days = heatmap.getByRole('button');
  const reading = heatmap.getByRole('status');
  await expect(days).toHaveCount(28);
  await expect(days).toHaveText(Array(28).fill(''));
  const shades = await heatmap.locator('i').evaluateAll(swatches =>
    swatches.map(swatch => getComputedStyle(swatch).backgroundColor));
  expect(new Set(shades).size).toBe(8);
  const emptyDays = heatmap.getByRole('button', { name: /00h 00m$/ });
  await expect(reading).toHaveText('2026-12-27 · 00h 00m studied');
  const subjects = heatmap.getByLabel('Heatmap subject');
  await expect(subjects).toHaveValue('');

  await click('Add study session');
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ index: 1 });
  const selected = await dialog.getByLabel('Subject', { exact: true }).inputValue();
  await dialog.getByLabel('Start date').fill('2026-12-26');
  await dialog.getByLabel('Start time').fill('23:35');
  await dialog.getByLabel('End date').fill('2026-12-27');
  await dialog.getByLabel('End time').fill('00:40');
  await save();
  const yesterday = heatmap.getByRole('button', { name: '2026-12-26 · 00h 25m' });
  await expect(days.first()).toHaveCSS('background-color', shades[0]);
  await expect(yesterday).toHaveCSS('background-color', shades[2]);
  await expect(days.last()).toHaveCSS('background-color', shades[3]);
  await expect(reading).toHaveText('2026-12-27 · 00h 40m studied');
  await yesterday.tap();
  await expect(yesterday).toHaveAttribute('aria-pressed', 'true');
  await expect(reading).toHaveText('2026-12-26 · 00h 25m studied');
  await days.first().tap();
  await expect(reading).toHaveText('2026-11-30 · 00h 00m studied');
  await days.last().click();
  await expect(reading).toHaveText('2026-12-27 · 00h 40m studied');
  await subjects.selectOption({ index: 2 });
  await expect(emptyDays).toHaveCount(28);
  await expect(reading).toHaveText('2026-12-27 · 00h 00m studied');
  await subjects.selectOption(selected);
  await expect(emptyDays).toHaveCount(26);
  await yesterday.press('Enter');
  await page.getByLabel('Study mode').selectOption('pomodoro');
  await expect(emptyDays).toHaveCount(28);
  await expect(reading).toHaveText('2026-12-26 · 00h 00m studied');
  await page.getByLabel('Study mode').selectOption('');
  await expect(reading).toHaveText('2026-12-26 · 00h 25m studied');

  for (const [index, end] of ['00:01', '00:15', '00:30', '01:00', '02:00', '04:00', '06:00', '08:00'].entries()) {
    const date = '2026-12-' + (24 - index);
    await click('Add study session');
    await dialog.getByLabel('Subject', { exact: true }).selectOption(selected);
    await dialog.getByLabel('Start date').fill(date);
    await dialog.getByLabel('Start time').fill('00:00');
    await dialog.getByLabel('End date').fill(date);
    await dialog.getByLabel('End time').fill(end);
    await save();
    const day = heatmap.getByRole('button', { name: new RegExp('^' + date) });
    await expect(day).toHaveCSS('background-color', shades[Math.min(index + 1, 7)]);
  }

  await page.goto('/#calendar');
  const calendar = page.locator('#work-calendar');
  const studied = calendar.getByText(/^Studied /);
  await expect(studied).toHaveText('Studied 00h 40m');
  await calendar.getByRole('button', { name: '2026-12-26' }).tap();
  await expect(studied).toHaveText('Studied 00h 25m');
  await calendar.getByRole('button', { name: '2026-12-25' }).click();
  await expect(studied).toHaveText('Studied 00h 00m');
  await calendar.getByRole('button', { name: 'Today', exact: true }).tap();
  await expect(studied).toHaveText('Studied 00h 40m');
});

test('selecting a city shows its weather icon and remembers the city after reload', async ({ page }) => {
  const calls: string[] = [];
  const conditions: Record<string, string[]> = {
    Pune: ['partly', 'Partly cloudy'], Kolkata: ['cloud', 'Overcast'], Delhi: ['sun', 'Clear'], Mumbai: ['rain', 'Rain'],
  };
  await page.route('**/api/environment?*', async route => {
    const city = new URL(route.request().url()).searchParams.get('city')!;
    const [icon, condition] = conditions[city];
    calls.push(city);
    await route.fulfill({ json: {
      weather: { temperature: city === 'Pune' ? 22 : 25, humidity: 65, icon, condition, wind: 17, time: '2026-01-01T16:30',
        sunrise: '2026-01-01T06:10', sunset: '2026-01-01T18:09' },
      air: { aqi: 53, category: 'Moderate', time: '2026-01-01T16:00' }
    } });
  });
  await page.goto('/#dashboard');
  const picker = page.getByLabel('Weather city');
  await picker.selectOption({ label: 'Pune' });
  const dashboard = page.locator('#work-dashboard');
  await expect(dashboard).toContainText('22 °C');
  await expect(dashboard).toContainText('06:10 / 18:09');
  await expect(dashboard.locator('.sky-status')).toContainText('Partly cloudy');
  await expect(dashboard.locator('.sky-status')).toContainText('17 km/h');
  await expect(dashboard.locator('.sky-status img').first()).toHaveAttribute('src', '/tablet/sky/partly.svg');
  await expect.poll(() => dashboard.locator('img').evaluateAll(items => items.every(img => img instanceof HTMLImageElement && img.naturalWidth > 0))).toBe(true);
  await expect(dashboard).toContainText('Moderate');
  for (const city of ['Kolkata', 'Delhi', 'Mumbai']) {
    await picker.selectOption({ label: city });
    const condition = dashboard.locator('.sky-status');
    await expect(condition).toContainText(conditions[city][1]);
    const icon = condition.locator('img').first();
    await expect(icon).toHaveAttribute('src', '/tablet/sky/' + conditions[city][0] + '.svg');
    await expect.poll(() => icon.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(dashboard).toContainText('25 °C');
  await page.reload();
  await expect(picker).toHaveValue('Mumbai');
  await expect(dashboard).toContainText('25 °C');
  expect(calls).toEqual(['Pune', 'Kolkata', 'Delhi', 'Mumbai', 'Mumbai']);
});

test('M8 dashboard uses saved coordinates only on refresh and labels gateway failures', async ({ page }) => {
  const { click, save, dialog } = controls(page);
  let calls = 0;
  await page.route('**/api/environment?*', async route => {
    calls++;
    await route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/#dashboard');
  await click('Environment settings');
  await dialog.getByLabel('Location label').fill('Study room');
  await dialog.getByLabel('Latitude').fill('18.52');
  await dialog.getByLabel('Longitude').fill('73.86');
  await save();
  await page.reload();
  await expect(page.locator('#work-dashboard')).toContainText('Study room');
  expect(calls).toEqual(0);
  await click('Refresh weather');
  await expect(page.locator('#work-dashboard')).toContainText('Pair tablet first');
  expect(calls).toEqual(1);
});

test('hosted dashboard labels the server download independently of Wi-Fi', async ({ page, baseURL }) => {
  await page.route('https://studydeck.example/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/network/download') {
      await route.fulfill({ contentType: 'application/octet-stream', body: Buffer.alloc(524288) });
    } else {
      await route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
    }
  });
  await page.goto('https://studydeck.example/tablet/index.html#dashboard');
  const dashboard = page.locator('#work-dashboard');
  const speed = dashboard.locator('.work-metric').filter({ hasText: 'Download speed' });
  await expect(speed).toContainText(/\d+\.\d Mbps/);
  await expect(speed).toContainText('From StudyDeck server');
  await expect(dashboard).not.toContainText(/Tablet to laptop|Wi-Fi speed|LAN download|Laptop gateway/);
});

test('LAN shows a measured speed on entry and reuses it across reload during cooldown', async ({ page }) => {
  let downloads = 0;
  await page.route('**/api/network/download?*', async route => {
    downloads++;
    await route.fulfill({ contentType: 'application/octet-stream', body: Buffer.alloc(524288) });
  });
  await page.goto('/#dashboard');
  const speed = page.locator('#work-dashboard .work-metric').filter({ hasText: 'LAN download' });
  await expect(speed).toContainText(/\d+\.\d Mbps/);
  await expect(speed).toContainText('From local server');
  expect(parseFloat(await speed.locator('strong').innerText())).toBeGreaterThan(0);
  const result = await speed.locator('strong').innerText();
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeDisabled();
  await expect(retry).toHaveCSS('background-color','rgb(52, 52, 52)');
  await expect(page.locator('#work-dashboard')).not.toContainText(/Retry in|Gateway latency/);
  await page.reload();
  await expect(speed).toContainText(result);
  await expect(page.locator('#work-dashboard')).toContainText('Reachable');
  expect(downloads).toBe(1);
  await page.clock.install();
  await page.clock.fastForward(31000);
  await expect(retry).toBeEnabled();
  await expect(retry).toHaveCSS('background-color','rgb(245, 245, 245)');
  expect(downloads).toBe(1);
  await retry.click();
  await expect.poll(() => downloads).toBe(2);
});

test('LAN rejects a partial download even when the gateway responds', async ({ page }) => {
  await page.route('**/api/network/download?*', route => route.fulfill({ body: Buffer.alloc(512) }));
  await page.goto('/#dashboard');
  const dashboard = page.locator('#work-dashboard');
  await expect(dashboard).toContainText('Throughput unavailable');
  await expect(dashboard).toContainText('Reachable');
  await expect(dashboard).not.toContainText('Mbps');
});

test('breathing break cues, sound controls, completion and early dismissal', async ({ page }) => {
  const audio: string[] = [];
  await page.clock.install();
  page.on('request', request => { if (request.url().endsWith('/breathe.mp3')) audio.push(request.url()); });
  await page.goto('/#dashboard');
  const start = page.getByRole('button', { name: /Start breathing break/ });
  await expect(start).toBeVisible();
  expect(audio).toHaveLength(0);
  await start.tap();
  const guide = page.getByRole('dialog', { name: 'Breathing break' });
  await expect(guide).toContainText('Breathe in');
  await expect.poll(() => audio.length).toBeGreaterThan(0);
  await guide.getByRole('button', { name: 'Mute music', exact: true }).tap();
  await expect(guide).toContainText('Unmute music');
  await page.clock.fastForward(4800);
  await expect(guide).toContainText('Breathe out');
  await page.clock.fastForward(57000);
  await expect(guide).toContainText('Complete');
  await guide.getByRole('button', { name: 'Done' }).tap();
  await expect(guide).toHaveCount(0);
  await start.tap();
  const duration = guide.getByLabel('Duration');
  await duration.selectOption('3');
  await expect(guide).toContainText('03:00');
  await duration.selectOption('10');
  await expect(guide).toContainText('10:00');
  await duration.selectOption('5');
  await page.clock.fastForward(61500);
  await expect(guide).toContainText(/03:5[78]/);
  await expect(guide).not.toContainText('Complete');
  await guide.getByRole('button', { name: 'End break' }).tap();
  await expect(guide).toHaveCount(0);
});

test('Pomodoro and Free Timer flip changed digits and respect reduced motion', async ({ page }) => {
  const { dialog, save, click, panel } = controls(page);
  await page.clock.install({ time: new Date('2026-12-27T05:29:57Z') });
  await page.clock.pauseAt(new Date('2026-12-27T05:30:00Z'));
  await page.goto('/#pomodoro');
  const timer = page.getByRole('timer');
  await click('Start');
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel('Focus minutes').fill('1');
  await save();
  await expect(timer).toHaveAttribute('aria-label', '00:01:00');
  await page.clock.runFor(1000);
  await expect(timer).toHaveAttribute('aria-label', '00:00:59');
  await expect(timer.locator('.is-flipping')).toHaveCount(3);
  await expect(timer.locator('.is-flipping .flap-top.flap-hinge').last()).toHaveCSS('animation-name', 'fold-old-top');
  await page.clock.runFor(400);
  await expect(timer.locator('.is-flipping')).toHaveCount(0);

  await panel('timer');
  await click('Start');
  await save();
  await expect(timer).toHaveAttribute('aria-label', '00:00:00');
  await page.clock.runFor(1600);
  await expect(timer).toHaveAttribute('aria-label', '00:00:01');
  await expect(timer.locator('.is-flipping')).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.runFor(1000);
  await expect(timer).toHaveAttribute('aria-label', '00:00:02');
  await expect(timer.locator('.is-flipping')).toHaveCount(0);
  await page.clock.fastForward(360000000);
  await expect(timer).toHaveAttribute('aria-label', '100:00:02');
  await expect(timer.locator('.clock-flap')).toHaveCount(7);
  await click('Stop & Save');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await click('Countdown');
  await click('Start');
  await dialog.getByLabel('Countdown hours').fill('1000');
  await dialog.getByLabel('Countdown minutes').fill('0');
  await save();
  await expect(timer).toHaveAttribute('aria-label', '1000:00:00');
  await page.clock.runFor(1000);
  await expect(timer).toHaveAttribute('aria-label', '999:59:59');
  await expect(timer.locator('.clock-flap')).toHaveCount(7);
  await expect(timer.locator('.is-flipping')).toHaveCount(7);
});

test('Free Timer hides seconds across reloads while counting and finishing normally', async ({ page }) => {
  const { click, dialog, save, panel } = controls(page);
  const start = new Date('2026-12-27T05:30:00Z');
  await page.clock.install({ time: new Date(start.getTime() - 1000) });
  await page.clock.pauseAt(start);
  await page.goto('/#timer');
  const timer = page.getByRole('timer');
  const footer = page.locator('#deck-footer');
  await expect(footer.getByRole('button', { name: 'Hide seconds' })).toBeVisible();
  await expect(page.locator('#work-timer').getByRole('button', { name: 'Hide seconds' })).toHaveCount(0);
  await click('Hide seconds');
  await expect(timer).toHaveAttribute('aria-label', '00:00');
  await click('Start');
  await save();
  await page.clock.fastForward(61000);
  await expect(timer).toHaveAttribute('aria-label', '00:01');
  await page.reload();
  await expect(timer).toHaveAttribute('aria-label', '00:01');
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(footer.getByRole('button', { name: 'Show seconds' })).toBeVisible();
  await expect.poll(async () => {
    const content = (await page.locator('#deck-view').boundingBox())!;
    const controls = (await footer.boundingBox())!;
    return content.y + content.height - controls.y;
  }).toBeLessThanOrEqual(1);
  await click('Show seconds');
  await expect(timer).toHaveAttribute('aria-label', '00:01:01');
  await click('Stop & Save');

  await click('Hide seconds');
  await click('Countdown');
  await click('Start');
  await dialog.getByLabel('Countdown minutes').fill('0');
  await dialog.getByLabel('Countdown seconds').fill('3');
  await save();
  await expect(timer).toHaveAttribute('aria-label', '00:01');
  await page.clock.runFor(2000);
  await expect(timer).toHaveAttribute('aria-label', '00:01');
  await page.clock.runFor(1000);
  await expect(page.locator('#work-notice')).toContainText('Countdown complete');
  await panel('pomodoro');
  await expect(timer).toHaveAttribute('aria-label', '00:25:00');
  await click('Hide seconds');
  await expect(timer).toHaveAttribute('aria-label', '00:25');
  await panel('timer');
  await click('Show seconds');
  await panel('pomodoro');
  await expect(timer).toHaveAttribute('aria-label', '00:25');
  await page.reload();
  await expect(timer).toHaveAttribute('aria-label', '00:25');
});

test('Free Timer reset uses a confirmation inside native fullscreen', async ({ page }) => {
  const { click, dialog, save } = controls(page);
  const fullscreen = () => page.evaluate(() => document.fullscreenElement?.id);
  await page.goto('/#timer');
  await click('Start');
  await save();
  await click('Focus display');
  await expect.poll(fullscreen).toBe('deck-shell');
  await page.locator('#immersive-name').tap();
  await click('Reset');
  await expect(dialog).toHaveAccessibleName('Discard this timer?');
  await expect.poll(fullscreen).toBe('deck-shell');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await click('Reset');
  await dialog.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(fullscreen).toBe('deck-shell');
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
});

test('Pomodoro skips ready and paused breaks without losing focus credit', async ({ page }) => {
  const { dialog, save, click } = controls(page);
  await page.clock.install();
  await page.goto('/#pomodoro');
  const pomodoro = page.locator('#work-pomodoro');
  const completed = pomodoro.locator('.work-metric .work-number');
  const skip = page.locator('#deck-footer').getByRole('button', { name: 'Skip break', exact: true });
  await expect(skip).toHaveCount(0);
  await click('Hide seconds');
  await click('Start');
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel('Focus minutes').fill('1');
  await dialog.getByLabel('Sessions before long break').fill('2');
  await dialog.getByLabel('Ring on completion').uncheck();
  await save();
  await page.clock.fastForward(50000);
  await expect(pomodoro.getByRole('timer')).toHaveAttribute('aria-label', '00:01');
  await page.clock.fastForward(11000);
  await expect(pomodoro).toContainText('Short break · Ready · Cycle 1');
  await skip.tap();
  await expect(pomodoro).toContainText('Focus · Ready · Cycle 1');
  await expect(completed).toHaveText('1');
  await expect(skip).toHaveCount(0);
  await page.reload();
  await expect(pomodoro).toContainText('Focus · Ready · Cycle 1');

  await click('Start');
  await expect(dialog.getByLabel('Phase')).toHaveValue('focus');
  await save();
  await page.clock.fastForward(61000);
  await expect(pomodoro).toContainText('Long break · Ready');
  await skip.tap();
  await expect(pomodoro).toContainText('Focus · Ready');
  await expect(completed).toHaveText('2');

  await click('Start');
  await dialog.getByLabel('Phase').selectOption('short');
  await save();
  await expect(skip).toBeVisible();
  await page.clock.runFor(1500);
  await click('Pause');
  await expect(pomodoro).toContainText('Short break · paused');
  await skip.tap();
  await expect(pomodoro).toContainText('Focus · Ready');
  await expect(completed).toHaveText('2');
  await expect(skip).toHaveCount(0);
});

test('countdown wheels support tablet swipes, taps and editing and play the selected music once', async ({ page }) => {
  const { dialog, click, save } = controls(page);
  await page.clock.install();
  await page.addInitScript(() => {
    const actual = window.Audio;
    const alerts: HTMLAudioElement[] = [];
    Object.assign(window, { alerts });
    window.Audio = function (url: string) {
      const audio = new actual(url);
      audio.addEventListener('playing', () => alerts.push(audio));
      return audio;
    } as unknown as typeof Audio;
  });
  const clips = () => page.evaluate(() => (window as any).alerts.map((el: HTMLAudioElement) => el.src.split('/').pop()));
  await page.goto('/#timer');
  await click('Countdown');
  await click('Start');
  const hours = dialog.getByLabel('Countdown hours');
  const minutes = dialog.getByLabel('Countdown minutes');
  const seconds = dialog.getByLabel('Countdown seconds');
  const mode = dialog.getByLabel('Mode', { exact: true });
  const music = dialog.getByLabel('Finish sound', { exact: true });
  await expect(music).toHaveValue('music');
  await expect(dialog.locator('.time-wheel')).toHaveCount(3);
  await expect(dialog.locator('.time-wheels')).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('[type=submit]')).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByLabel('Linked task')).toBeHidden();
  await dialog.getByRole('button', { name: 'Study details' }).tap();
  await expect(dialog.getByLabel('Linked task')).toBeVisible();
  await dialog.getByRole('button', { name: 'Study details' }).tap();
  await expect(dialog.getByLabel('Decrease hours')).toBeDisabled();
  await dialog.getByLabel('Increase hours').tap();
  expect(Number(await hours.inputValue())).toBe(1);
  await dialog.getByLabel('Decrease hours').tap();
  await minutes.fill('0');
  await dialog.getByLabel('Decrease minutes').tap();
  expect(Number(await minutes.inputValue())).toBe(59);
  await dialog.getByLabel('Increase minutes').tap();
  expect(Number(await minutes.inputValue())).toBe(0);
  await dialog.locator('[type=submit]').tap();
  await expect(dialog.getByRole('alert')).toContainText('positive countdown');
  const input = await seconds.boundingBox();
  const x = input!.x + input!.width / 2;
  const y = input!.y + input!.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let n = 1; n <= 6; n++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - n * 12 }] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(Number(await seconds.inputValue())).toBe(2);
  await expect(page).toHaveURL(/#timer$/);
  await mode.selectOption('stopwatch');
  await expect(dialog.locator('.time-wheels')).toBeHidden();
  await expect(music).toBeHidden();
  await mode.selectOption('countdown');
  expect(Number(await seconds.inputValue())).toBe(2);
  const preview = dialog.getByRole('button', { name: 'Preview', exact: true });
  await preview.tap();
  await expect.poll(clips).toEqual(['finish.mp3']);
  await save();
  await expect.poll(() => page.evaluate(() => (window as any).alerts[0].paused)).toBe(true);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward(3500);
  await expect(page.locator('#work-notice')).toContainText('Countdown complete');
  await expect.poll(clips).toEqual(['finish.mp3', 'finish.mp3']);
  await page.clock.fastForward(10000);
  expect(await clips()).toEqual(['finish.mp3', 'finish.mp3']);
  await click('Start');
  await music.selectOption('chime');
  await preview.tap();
  await expect.poll(clips).toEqual(['finish.mp3', 'finish.mp3', 'complete.wav']);
  await dialog.getByLabel('Ring on completion').uncheck();
  await expect(preview).toBeDisabled();
  await dialog.getByLabel('Ring on completion').check();
  await dialog.getByLabel('Countdown minutes').fill('0');
  await dialog.getByLabel('Countdown seconds').fill('3');
  await save();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward(4000);
  await expect.poll(clips).toEqual(['finish.mp3', 'finish.mp3', 'complete.wav', 'complete.wav']);
});

test('a Pomodoro finish rings three times, a muted countdown still shows its alert', async ({ page }) => {
  const { dialog, save, click, panel } = controls(page);
  await page.clock.install();
  await page.addInitScript(() => {
    const actual = window.Audio;
    const tones: HTMLAudioElement[] = [];
    Object.assign(window, { tones });
    window.Audio = function (url: string) {
      const sound = new actual(url);
      if (url.endsWith('complete.wav')) {
        sound.addEventListener('playing', () => tones.push(sound));
      }
      return sound;
    } as unknown as typeof Audio;
  });
  const toneCount = () => page.evaluate(() => (window as any).tones.length);
  await page.goto('/#pomodoro');
  await click('Start');
  await dialog.getByLabel('Subject', { exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel('Focus minutes').fill('1');
  await expect(dialog.getByLabel('Ring on completion')).toBeChecked();
  await dialog.getByRole('button', { name: 'Test chime' }).tap();
  await expect.poll(toneCount).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as any).tones[0].ended)).toBe(true);
  await save();
  await click('Pause');
  await click('Resume');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(page.locator('#work-notice')).toContainText('Pomodoro complete');
  await expect.poll(toneCount).toBe(2);
  await panel('timer');
  await click('Countdown');
  await click('Start');
  await dialog.getByLabel('Countdown minutes').fill('0');
  await dialog.getByLabel('Countdown seconds').fill('3');
  await dialog.getByLabel('Ring on completion').uncheck();
  await save();
  await click('Pause');
  await click('Resume');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.clock.fastForward(4000);
  await expect(page.locator('#work-notice')).toContainText('Countdown complete');
  expect(await toneCount()).toBe(2);
});
