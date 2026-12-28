import { expect, test } from '@playwright/test';

const orderedPanels = [
  ['menu', 'Main Menu'], ['dashboard', 'Dashboard'], ['study', 'Study Overview'], ['clock', 'Flip Clock'],
  ['pomodoro', 'Pomodoro'], ['timer', 'Free Timer'], ['subjects', 'Subjects & Topics'],
  ['tasks', 'Tasks'], ['calendar', 'Calendar'], ['drive', 'Drive'],
];

test('navigates the ten-panel console without a document reload', async ({ page }) => {
  await page.goto('/');
  const launcher = page.getByRole('navigation', { name: 'StudyDeck launcher' });
  await expect(launcher.getByRole('link')).toHaveCount(9);
  await expect(page.locator('#deck-footer')).toBeHidden();
  await expect(page.locator('#page-index')).toHaveCount(0);
  const elements = await page.locator('[data-panel]').all();
  const loaded: string[] = [];
  page.on('request', (request) => { if (request.resourceType() === 'document') loaded.push(request.url()); });

  for (const [index, [hash, name]] of orderedPanels.entries()) {
    if (index > 0) await page.getByRole('button', { name: 'Next panel' }).click();
    await expect(page).toHaveURL(new RegExp('#' + hash + '$'));
    await expect(page.locator('#page-title')).toHaveText(index === 0 ? 'StudyDeck' : name);
    await expect(elements[index]).toBeVisible();
    await expect(page.locator('[data-panel]:visible')).toHaveCount(1);
  }

  await page.goBack();
  await expect(page).toHaveURL(/#calendar$/);
  await page.goForward();
  await expect(page).toHaveURL(/#drive$/);
  await page.getByRole('button', { name: 'Next panel' }).click();
  await expect(page).toHaveURL(/#menu$/);
  await page.getByRole('button', { name: 'Previous panel' }).click();
  await expect(page).toHaveURL(/#drive$/);
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/#calendar$/);
  await page.getByRole('link', { name: 'Home menu' }).click();
  await expect(page).toHaveURL(/#menu$/);
  await launcher.getByRole('link', { name: 'Study Overview' }).click();
  await expect(page).toHaveURL(/#study$/);
  expect(loaded).toEqual([]);
});

test('swipes at the physical viewport and preserves vertical scroll on portrait', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 479 });
  await page.goto('/');
  const session = await page.context().newCDPSession(page);

  async function gesture(x: number, y: number, dx: number, dy: number) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 6; step++) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + dx * step / 6, y: y + dy * step / 6 }],
      });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  const tile = await page.getByRole('navigation', { name: 'StudyDeck launcher' }).getByRole('link', { name: 'Dashboard' }).boundingBox();
  expect(tile).not.toBeNull();
  await gesture(tile!.x + tile!.width / 2, tile!.y + tile!.height / 2, -145, 0);
  await expect(page).toHaveURL(/#dashboard$/);
  await gesture(410, 300, 145, 0);
  await expect(page).toHaveURL(/#menu$/);
  await page.getByRole('navigation', { name: 'StudyDeck launcher' }).getByRole('link', { name: 'Drive' }).click();
  await expect(page).toHaveURL(/#drive$/);
  await gesture(410, 300, 145, 0);
  await expect(page).toHaveURL(/#calendar$/);
  await expect(page.locator('#page-title')).toHaveText('Calendar');
  await page.getByRole('button', { name: 'Next panel' }).tap();
  await expect(page).toHaveURL(/#drive$/);
  for (const hash of ['calendar', 'tasks']) {
    await gesture(410, 300, 145, 0);
    await expect(page).toHaveURL(new RegExp('#' + hash + '$'));
  }
  for (const hash of ['calendar', 'drive', 'menu']) {
    await gesture(410, 300, -145, 0);
    await expect(page).toHaveURL(new RegExp('#' + hash + '$'));
  }
  await gesture(410, 300, 145, 0);
  await expect(page).toHaveURL(/#drive$/);
  await page.getByRole('link', { name: 'Home menu' }).tap();
  await expect(page).toHaveURL(/#menu$/);

  await page.setViewportSize({ width: 360, height: 640 });
  const view = page.locator('#deck-view');
  await view.evaluate((element) => {
    const extension = document.createElement('div');
    extension.style.height = '400px';
    element.querySelector('[data-panel="menu"]')?.appendChild(extension);
  });
  await gesture(150, 410, 5, -235);
  await expect(page).toHaveURL(/#menu$/);
  await expect.poll(() => view.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Next panel' }).click();
  await expect(page).toHaveURL(/#dashboard$/);
  await page.getByRole('link', { name: 'Home menu' }).click();
  await expect.poll(() => view.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test('the Flip Clock follows timestamps, saves preferences, and returns from focus mode', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 479 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('studydeck:display:v1')) {
      localStorage.setItem('studydeck:display:v1', '{"motion":false}');
    }
  });
  await page.clock.install({ time: new Date('2026-12-26T18:29:55Z') });
  await page.clock.pauseAt(new Date('2026-12-26T18:29:58Z'));
  await page.goto('/#clock');
  await expect(page).toHaveURL(/#clock$/);
  await expect(page.locator('#clock-hours')).toHaveAttribute('data-value', '23');
  await expect(page.locator('#clock-minutes')).toHaveAttribute('data-value', '59');
  expect((await page.locator('.clock-flap').first().boundingBox())!.height).toBeGreaterThan(200);
  await page.clock.runFor(1050);
  await expect(page.locator('#clock-seconds')).toHaveAttribute('data-value', '59');
  await expect(page.locator('.clock-flap.is-flipping')).toHaveCount(1);
  await expect(page.locator('#clock-seconds .is-flipping .flap-top.flap-hinge')).toHaveCSS('animation-name', 'fold-old-top');
  await page.clock.runFor(1450);
  await expect(page.locator('#clock-hours')).toHaveAttribute('data-value', '00');
  await expect(page.locator('#clock-minutes')).toHaveAttribute('data-value', '00');
  await expect(page.locator('#clock-date')).toContainText('Sunday · 27 Dec 2026');
  await page.getByRole('button', { name: 'Display controls' }).click();
  await page.getByRole('button', { name: 'Toggle 12-hour or 24-hour clock' }).click();
  await expect(page.locator('#clock-hours')).toHaveAttribute('data-value', '12');
  await expect(page.locator('#clock-period')).toHaveText('AM');
  await page.getByRole('button', { name: 'Seconds on' }).click();
  await expect(page.locator('#clock-seconds')).toBeHidden();
  await page.reload();
  await expect(page.locator('#clock-seconds')).toBeHidden();
  await expect(page.locator('#clock-period')).toBeVisible();
  await page.getByRole('button', { name: 'Display controls' }).click();
  await page.getByRole('button', { name: 'Distraction-free' }).click();
  await expect(page.locator('#deck-header')).toBeHidden();
  await expect(page.locator('#deck-footer')).toBeHidden();
  await page.locator('#clock-face').tap();
  await expect(page.locator('#deck-header')).toBeVisible();
  await page.getByRole('button', { name: 'Exit distraction-free' }).click();
  await expect(page.locator('#deck-header')).toBeVisible();
  await expect(page.locator('#deck-footer')).toBeHidden();
});

test('Home and Dashboard flip changed digits on minute rollover', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 479 });
  await page.clock.install({ time: new Date('2026-12-26T18:28:55Z') });
  await page.clock.pauseAt(new Date('2026-12-26T18:28:58Z'));
  await page.goto('/#menu');
  const home = page.locator('#menu-time');
  await expect(home).toHaveAttribute('aria-label', '23:58');
  await expect(home.locator('.clock-flap')).toHaveCount(4);
  await page.clock.runFor(2000);
  await expect(home).toHaveAttribute('aria-label', '23:59');
  await expect(home.locator('.is-flipping')).toHaveCount(1);
  await expect(home.locator('.is-flipping .flap-top.flap-hinge')).toHaveCSS('animation-name', 'fold-old-top');

  await page.getByRole('navigation', { name: 'StudyDeck launcher' }).getByRole('link', { name: 'Dashboard' }).tap();
  const dashboard = page.locator('#work-dashboard').getByRole('timer');
  await expect(dashboard).toHaveAttribute('aria-label', '23:59');
  await page.clock.runFor(60000);
  await expect(dashboard).toHaveAttribute('aria-label', '00:00');
  await expect(dashboard.locator('.is-flipping')).toHaveCount(4);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.runFor(60000);
  await expect(dashboard).toHaveAttribute('aria-label', '00:01');
  await expect(dashboard.locator('.is-flipping')).toHaveCount(0);
});

test('settings preserve startup preferences and ambient clock returns to the prior panel', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-27T05:30:00Z') });
  await page.goto('/tablet/index.html#tasks');
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Console Settings' });
  await expect(settings).toBeVisible();
  await page.getByLabel('Startup screen').selectOption('last');
  await page.getByLabel('Ambient clock after').selectOption('1');
  await page.getByLabel('Show date').uncheck();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(settings).toBeHidden();
  await page.goto('/tablet/index.html?launch=1');
  await expect(page).toHaveURL(/#tasks$/);
  await page.clock.fastForward(61000);
  await expect(page.locator('[data-panel="clock"]')).toBeVisible();
  await expect(page.locator('#clock-date')).toBeHidden();
  await expect(page).toHaveURL(/#tasks$/);
  await page.locator('#clock-face').tap();
  await page.getByRole('button', { name: 'Exit distraction-free' }).click();
  await expect(page.locator('#page-title')).toHaveText('Tasks');
  await expect(page.locator('[data-panel="tasks"]')).toBeVisible();
});

test('hosts local fonts and displays a working clock with fonts and storage disabled', async ({ page, request }) => {
  for (const name of ['anton.woff', 'barlow-condensed-600.woff']) {
    const response = await request.get('/tablet/fonts/' + name);
    expect(response.ok()).toBe(true);
    expect((await response.body()).subarray(0, 4).toString()).toBe('wOFF');
  }
  await page.route('**/tablet/fonts/*.woff', (route) => route.abort());
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new Error('Storage unavailable'); },
  }));
  await page.goto('/tablet/index.html#clock');
  await expect(page.locator('#clock-hours')).toHaveAttribute('data-value', /\d{2}/);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Clock format').selectOption('12');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('status')).toContainText('applied for this session');
  await page.keyboard.press('Escape');
  await expect(page.locator('#clock-period')).toBeVisible();
});

test('fullscreen on a non-clock panel hides both bars until a tap', async ({ page }) => {
  await page.goto('/tablet/index.html#tasks');
  const header = page.locator('#deck-header');
  const footer = page.locator('#deck-footer');
  const surface = page.locator('#deck-view');

  await expect(footer).toBeHidden();
  await header.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('deck-shell');
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await surface.tap({ position: { x: 20, y: 130 } });
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await header.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Console Settings' })).toBeVisible();
  expect(await page.evaluate(() => !!document.fullscreenElement?.querySelector('#settings-dialog'))).toBe(true);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(header.getByRole('button', { name: 'Settings' })).toBeFocused();
  await surface.tap({ position: { x: 20, y: 130 } });
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/#calendar$/);
  await expect(header).toBeHidden();
  await page.locator('#immersive-name').tap();
  for (const remaining of [3, 2, 1]) {
    await footer.getByRole('button', { name: 'Back (' + remaining + ' left)' }).tap();
    if (remaining > 1) {
      await expect(footer).toContainText('Back (' + (remaining - 1) + ' left)');
      await expect(page.locator('#deck-shell')).toHaveClass(/is-immersive/);
      await expect(page).toHaveURL(/#calendar$/);
    }
  }
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBe(null);
  await expect(header).toBeVisible();
  await expect(footer).toBeHidden();
  await header.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('deck-shell');
  await page.locator('#immersive-name').tap();
  await header.getByRole('button', { name: 'Back (3 left)' }).tap();
  await expect(header).toContainText('Back (2 left)');
  await page.keyboard.press('Escape');
  await expect(header).toContainText('Back (1 left)');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBe(null);
  await expect(footer).toBeHidden();
});

test('fullscreen survives screen wake and tab reload without spending a Back press', async ({ page }) => {
  await page.clock.install();
  await page.goto('/#tasks');
  const shell = page.locator('#deck-shell');
  const header = page.locator('#deck-header');
  const title = page.locator('#immersive-name');
  const nativeFullscreen = () => page.evaluate(() => document.fullscreenElement?.id || '');
  await header.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
  await expect.poll(nativeFullscreen).toBe('deck-shell');
  await title.tap();
  await header.getByRole('button', { name: 'Back (3 left)' }).tap();
  await expect(header).toContainText('Back (2 left)');
  await page.locator('#deck-view').tap({ position: { x: 20, y: 130 } });
  await expect(header).toBeHidden();

  await page.evaluate(async () => {
    await document.exitFullscreen();
    document.dispatchEvent(new Event('fullscreenchange'));
  });
  await page.clock.runFor(500);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(nativeFullscreen).toBe('');
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(shell).toHaveClass(/is-immersive/);
  await expect(header).toBeHidden();
  await expect(title).toHaveText('Tasks');
  await page.getByRole('button', { name: 'Add task', exact: true }).tap();
  await expect.poll(nativeFullscreen).toBe('deck-shell');
  const editor = page.getByRole('dialog', { name: 'Add task', exact: true });
  await expect(editor).toBeVisible();
  await editor.getByRole('button', { name: 'Cancel', exact: true }).tap();
  await title.tap();
  await expect(header).toContainText('Back (2 left)');

  await page.reload();
  await expect(shell).toHaveClass(/is-immersive/);
  await expect(header).toBeHidden();
  await expect(title).toHaveText('Tasks');
  await title.tap();
  await expect.poll(nativeFullscreen).toBe('deck-shell');
  await header.getByRole('button', { name: 'Back (2 left)' }).tap();
  await header.getByRole('button', { name: 'Back (1 left)' }).tap();
  await expect(shell).not.toHaveClass(/is-immersive/);
  await page.reload();
  await expect(shell).not.toHaveClass(/is-immersive/);
});

test('Home fills the tablet viewport and the header expands it when native fullscreen is blocked', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 479 });
  await page.addInitScript(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: true });
    Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Fullscreen blocked', 'NotAllowedError'));
  });
  await page.goto('/');
  const view = page.locator('#deck-view');
  const header = page.locator('#deck-header');
  const footer = page.locator('#deck-footer');

  async function checkMenuFit(minimumTileHeight: number) {
    const layout = await view.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const readout = element.querySelector('.menu-readout')!.getBoundingClientRect();
      const actions = element.querySelector('.menu-actions')!.getBoundingClientRect();
      const tile = element.querySelector('.menu-launcher a')!.getBoundingClientRect();
      return {
        topPadding: readout.top - bounds.top,
        bottomPadding: bounds.bottom - actions.bottom,
        tileHeight: tile.height,
        verticalOverflow: element.scrollHeight - element.clientHeight,
      };
    });
    expect(layout.topPadding).toBeLessThanOrEqual(14);
    expect(layout.bottomPadding).toBeGreaterThanOrEqual(0);
    expect(layout.bottomPadding).toBeLessThanOrEqual(14);
    expect(layout.tileHeight).toBeGreaterThanOrEqual(minimumTileHeight);
    expect(layout.verticalOverflow).toBeLessThanOrEqual(1);
  }

  await page.evaluate(() => document.fonts.ready);
  await checkMenuFit(76);
  await header.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
  await expect(page.locator('#deck-shell')).toHaveClass(/is-immersive/);
  await expect(header).toBeHidden();
  await checkMenuFit(92);
  await page.getByRole('link', { name: 'Open Flip Clock' }).tap();
  await expect(page).toHaveURL(/#clock$/);
  await expect(page.locator('#immersive-name')).toHaveText('Flip Clock');
  await expect(footer).toBeHidden();
  await page.locator('#clock-face').tap();
  await expect(footer.getByRole('button', { name: 'Back (3 left)' })).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  for (let remaining = 2; remaining >= 0; remaining--) {
    await page.goBack();
    if (remaining) {
      await expect(header).toContainText('Back (' + remaining + ' left)');
      await expect(page.locator('#deck-shell')).toHaveClass(/is-immersive/);
    }
    await expect(page).toHaveURL(/#clock$/);
  }
  await expect(page.locator('#deck-shell')).not.toHaveClass(/is-immersive/);
  await expect(header).toBeVisible();
  await expect(footer).toBeHidden();
  await page.locator('#home-link').tap();
  await expect(page.locator('.menu-readout')).toBeVisible();
  await checkMenuFit(76);
});

test('the Flip Clock fits portrait and updates with motion disabled', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-12-26T18:29:55Z') });
  await page.clock.pauseAt(new Date('2026-12-26T18:29:58Z'));
  await page.goto('/tablet/index.html#clock');
  await expect(page.locator('#clock-seconds')).toHaveAttribute('data-value', '58');
  await expect(page.locator('[data-panel]:visible')).toHaveCount(1);
  await page.clock.runFor(1050);
  await expect(page.locator('#clock-seconds')).toHaveAttribute('data-value', '59');
  await expect(page.locator('.is-flipping')).toHaveCount(0);
  expect(await page.locator('#deck-view').evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(342);
  await page.getByRole('button', { name: 'Display controls' }).click();
  await page.getByRole('button', { name: 'Flip on' }).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.runFor(1000);
  await expect(page.locator('#clock-seconds')).toHaveAttribute('data-value', '00');
  await expect(page.locator('.is-flipping')).toHaveCount(0);
});
