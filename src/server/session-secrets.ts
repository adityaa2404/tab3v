import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function randomToken() {
  return randomBytes(32).toString('base64url');
}

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function matchesSecret(left: string, right: string) {
  const first = Buffer.from(left);
  const second = Buffer.from(right);
  return first.length === second.length && timingSafeEqual(first, second);
}

export function digest(secret: string, purpose: 'pair' | 'device' | 'csrf' | 'csrf-token', value: string) {
  return createHmac('sha256', secret).update(purpose + ':' + value).digest('hex');
}

export function newPairingCode() {
  return randomBytes(8).toString('hex').toUpperCase();
}
