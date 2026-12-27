import { NextResponse } from 'next/server';

const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;
const privateIpv4 = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/;

export function gatewayOrigin(request: Request) {
  const host = (request.headers.get('host') || '').toLowerCase();
  const configured = process.env.APP_PUBLIC_ORIGIN;
  if (configured === 'https://' + host && host) return configured;
  if (loopback.test(host)) return 'http://' + host;
  const hosts = (process.env.APP_ALLOWED_HOSTS || '').split(',').map((host) => host.trim().toLowerCase());
  if (process.env.APP_ALLOW_INSECURE_LAN === 'true' && privateIpv4.test(host) && hosts.includes(host)) {
    return 'http://' + host;
  }
  return null;
}

export function adminOrigin(request: Request) {
  const origin = gatewayOrigin(request);
  return origin && (origin.startsWith('https://') || loopback.test(origin.slice('http://'.length))) ? origin : null;
}

export function json(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function apiError(status: number, code: string, message: string) {
  return json({ error: { code, message } }, status);
}

export class RequestError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export async function readRequestText(request: Request, contentType: string, limit: number) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== contentType) {
    throw new RequestError(415, 'CONTENT_TYPE', 'Unsupported request format.');
  }
  if (Number(request.headers.get('content-length')) > limit) {
    throw new RequestError(413, 'BODY_TOO_LARGE', 'The request is too large.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'BODY_REQUIRED', 'The request body is missing.');
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        throw new RequestError(413, 'BODY_TOO_LARGE', 'The request is too large.');
      }
      bytes.set(chunk.value, length);
      length += chunk.value.byteLength;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'INVALID_BODY', 'The request body could not be read.');
  } finally {
    reader.releaseLock();
  }
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function readJson(request: Request) {
  const body = await readRequestText(request, 'application/json', 2048);
  try {
    const data: unknown = JSON.parse(body);
    if (object(data)) return data;
  } catch {
    // Invalid JSON receives the same public error as a non-object body.
  }
  throw new RequestError(400, 'INVALID_BODY', 'Send a JSON object.');
}
