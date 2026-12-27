import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

export const runtime = 'nodejs';

const maxBodyBytes = 64 * 1024;

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function error(status: number, code: string, message: string) {
  return json({ error: { code, message } }, status);
}

function enabledForHost(host: string) {
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
  const testing = process.env.APP_ENABLE_DIAGNOSTIC_REPORTS === 'true';
  if (loopback) return process.env.NODE_ENV === 'development' || testing;

  const [address, port, extra] = host.split(':');
  const lan = testing && process.env.APP_ALLOW_INSECURE_LAN === 'true' &&
    (process.env.APP_ALLOWED_HOSTS || '').split(',').some((value) => value.trim() === host);
  return lan && extra === undefined && /^\d{1,5}$/.test(port ?? '') && isIPv4(address) &&
    /^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(address) &&
    Object.values(networkInterfaces()).flat().some((network) => network && !network.internal && network.address === address);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return { tooLarge: false, value: null };
  const bytes = new Uint8Array(maxBodyBytes);
  let length = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      if (length + item.value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        return { tooLarge: true, value: null };
      }
      bytes.set(item.value, length);
      length += item.value.byteLength;
    }
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    return { tooLarge: false, value };
  } finally {
    reader.releaseLock();
  }
}

function reportDocument(payload: unknown) {
  if (!isObject(payload)) return null;
  const receivedAt = new Date().toISOString();
  if (
    payload.kind === 'report' && (payload.source === 'compatibility' || payload.source === 'paste') &&
    typeof payload.report === 'string' && payload.report.trim()
  ) {
    return {
      filename: 'tablet-compatibility.json',
      data: { receivedAt, source: payload.source, report: payload.report },
    };
  }
  const storage = payload.storage;
  if (payload.kind === 'storage' && isObject(storage) && typeof storage.capturedAt === 'string' &&
      isObject(storage.indexedDB) && Array.isArray(storage.indexedDB.records) &&
      isObject(storage.localStorage) && Array.isArray(storage.localStorage.records)) {
    return {
      filename: 'tablet-diagnostic-records.json',
      data: { receivedAt, storage },
    };
  }
  return null;
}

async function saveReport(filename: string, data: object) {
  // Diagnostic files are generated at runtime and can contain device details.
  const directory = process.env.APP_DIAGNOSTIC_TEST_OUTPUT === 'true'
    ? join(/* turbopackIgnore: true */ process.cwd(), 'test-results', 'tablet-reports')
    : join(/* turbopackIgnore: true */ process.cwd(), 'reports');
  const temporary = join(directory, '.' + randomUUID() + '.tmp');
  await mkdir(directory, { mode: 0o700, recursive: true });
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, join(/* turbopackIgnore: true */ directory, filename));
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export async function POST(request: Request) {
  const host = (request.headers.get('host') || '').toLowerCase();
  const origin = request.headers.get('origin');
  if (!enabledForHost(host)) {
    return error(403, 'DIAGNOSTICS_DISABLED', 'Report transfer is enabled only on the local diagnostics server.');
  }
  if (origin !== null && origin !== 'http://' + host) {
    return error(403, 'FORBIDDEN', 'Send reports from this same StudyDeck address.');
  }
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type') || '')) {
    return error(415, 'UNSUPPORTED_CONTENT_TYPE', 'Send the report as JSON.');
  }
  const tooLarge = () => error(413, 'REPORT_TOO_LARGE', 'The transfer exceeds the 64 KB limit.');
  if (Number(request.headers.get('content-length')) > maxBodyBytes) return tooLarge();

  let body;
  try {
    body = await readBody(request);
  } catch {
    return error(400, 'INVALID_JSON', 'The report could not be read as JSON.');
  }
  if (body.tooLarge) return tooLarge();

  const document = reportDocument(body.value);
  if (!document) return error(400, 'INVALID_REPORT', 'A diagnostic report or storage snapshot is required.');

  try {
    await saveReport(document.filename, document.data);
  } catch {
    return error(500, 'SAVE_FAILED', 'The laptop could not save the report.');
  }
  return json({ ok: true, file: 'reports/' + document.filename });
}
