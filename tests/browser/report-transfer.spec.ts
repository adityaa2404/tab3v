import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const compatibility = '/tablet/compatibility.html';
const api = '/api/compatibility/report';
const reportFile = 'tablet-compatibility.json';
const storageFile = 'tablet-diagnostic-records.json';

async function storedReport(filename: string) {
  return JSON.parse(await readFile(join('test-results', 'tablet-reports', filename), 'utf8'));
}

test('transfers the full device report and confirms the laptop saved it', async ({ page }) => {
  await page.goto(compatibility);
  await expect(page.getByRole('button', { name: 'Refresh records' })).toBeEnabled();
  const report = await page.getByRole('textbox', { name: 'Device compatibility report' }).inputValue();
  expect(report).toContain('Binary XHR: Passed');
  await page.getByRole('button', { name: 'Send Report to Laptop' }).click();
  await expect(page.locator('#report-transfer-status')).toHaveText('Saved on laptop at reports/' + reportFile + '.');
  expect(await storedReport(reportFile)).toMatchObject({ source: 'compatibility', report });
});

test('pastes, retries, and transfers an existing report without running checks', async ({ page }) => {
  const automaticRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) automaticRequests.push(request.url());
  });
  await page.goto('/tablet/report-paste.html');
  expect(automaticRequests).toEqual([]);
  const input = page.getByRole('textbox', { name: 'Device report' });
  const send = page.getByRole('button', { name: 'Send Report to Laptop' });
  const status = page.locator('#report-transfer-status');
  await send.click();
  await expect(status).toHaveText('Paste a device report before sending.');
  expect(automaticRequests).toEqual([]);

  const report = 'StudyDeck M0 compatibility\nViewport: 1024 × 600\nStorage: checked';
  await input.fill(report);
  await page.route(api, (route) => route.abort());
  await send.click();
  await expect(status).toContainText('Could not reach the laptop');
  await expect(input).toHaveValue(report);
  await page.unroute(api);
  await send.click();
  await expect(status).toHaveText('Saved on laptop at reports/' + reportFile + '.');
  expect(await storedReport(reportFile)).toMatchObject({ source: 'paste', report });
});

test('inspects, exports and transfers only StudyDeck diagnostic keys', async ({ page }) => {
  await page.goto(compatibility);
  await expect(page.getByRole('button', { name: 'Refresh records' })).toBeEnabled();
  await page.evaluate(async () => {
    localStorage.setItem('unrelated-key', 'Unrelated localStorage value');
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('studydeck-compatibility', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('records', 'readwrite');
        tx.objectStore('records').put('Unrelated IndexedDB value', 'unrelated-key');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
  await page.getByRole('button', { name: 'Save test records' }).click();
  await expect(page.locator('#indexeddb-record')).toHaveText(/^Saved at /);
  await page.reload();
  const refresh = page.getByRole('button', { name: 'Refresh records' });
  await refresh.click();
  await expect(refresh).toBeEnabled();
  const idb = JSON.parse((await page.locator('#inspect-indexeddb').textContent())!);
  const local = JSON.parse((await page.locator('#inspect-local-storage').textContent())!);
  expect(idb).toMatchObject({
    database: 'studydeck-compatibility', objectStore: 'records', diagnosticKeys: ['probe', 'reopen'],
    records: [{ key: 'probe', present: false }, { key: 'reopen', present: true, value: { savedAt: expect.any(Number) } }],
    persistenceResult: expect.stringMatching(/^Found on page load/),
  });
  expect(local).toMatchObject({
    diagnosticKeys: ['studydeck-compatibility:probe', 'studydeck-compatibility:reopen'],
    records: [
      { key: 'studydeck-compatibility:probe', present: false },
      { key: 'studydeck-compatibility:reopen', present: true, value: { savedAt: expect.any(Number) } },
    ],
    persistenceResult: expect.stringMatching(/^Found on page load/),
  });
  expect(idb.approximateBytes).toBeGreaterThan(0);
  expect(local.approximateBytes).toBeGreaterThan(0);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export records as JSON' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(storageFile);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(exported).toMatchObject({ indexedDB: idb, localStorage: local });
  await page.getByRole('button', { name: 'Transfer records to laptop' }).click();
  await expect(page.locator('#storage-transfer-status')).toHaveText('Saved on laptop at reports/' + storageFile + '.');
  expect((await storedReport(storageFile)).storage).toEqual(exported);

  await page.getByRole('button', { name: 'Delete test records' }).click();
  await expect(refresh).toBeEnabled();
  const unrelated = await page.evaluate(async () => {
    const indexedValue = await new Promise((resolve, reject) => {
      const open = indexedDB.open('studydeck-compatibility', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('records').objectStore('records').get('unrelated-key');
        read.onsuccess = () => {
          db.close();
          resolve(read.result);
        };
        read.onerror = () => reject(read.error);
      };
    });
    return [localStorage.getItem('unrelated-key'), indexedValue];
  });
  expect(unrelated).toEqual(['Unrelated localStorage value', 'Unrelated IndexedDB value']);
});

test('provides a copyable JSON export when Blob downloads are unavailable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'Blob', { value: undefined }));
  await page.goto(compatibility);
  await page.getByRole('button', { name: 'Export records as JSON' }).click();
  await expect(page.locator('#storage-transfer-status')).toHaveText('JSON ready to copy below.');
  const json = await page.getByRole('textbox', { name: 'Diagnostic records JSON' }).inputValue();
  expect(JSON.parse(json).indexedDB.database).toBe('studydeck-compatibility');
});

test('rejects cross-origin, oversized, invalid and non-JSON submissions', async ({ request }) => {
  const crossOrigin = await request.post(api, {
    headers: { Origin: 'http://untrusted.invalid' },
    data: { kind: 'report', source: 'paste', report: 'report' },
  });
  expect(crossOrigin.status()).toBe(403);
  const oversized = await request.post(api, { data: { kind: 'report', source: 'paste', report: 'x'.repeat(65536) } });
  expect(oversized.status()).toBe(413);
  expect((await request.post(api, { data: { kind: 'report', source: 'paste', report: ' ' } })).status()).toBe(400);
  expect((await request.post(api, { headers: { 'Content-Type': 'text/plain' }, data: 'report' })).status()).toBe(415);
});
