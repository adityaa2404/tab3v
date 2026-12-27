import type { NextRequest, NextResponse } from 'next/server';
import { apiError, gatewayOrigin, json, object, readJson, RequestError } from './request';
import { digest, isToken, matchesSecret, randomToken } from './session-secrets';
import { gatewayClient, supabaseConfig } from './supabase';

const cookieName = 'studydeck_device';

function deviceCookie(response: NextResponse, secure: boolean, token = '') {
  response.cookies.set(cookieName, token, {
    path: '/api',
    httpOnly: true,
    sameSite: 'strict',
    secure,
    maxAge: token ? 30 * 86400 : 0,
  });
  return response;
}

function unavailable() {
  return apiError(503, 'UNAVAILABLE', 'StudyDeck cloud pairing is unavailable.');
}

function notConfigured() {
  return apiError(503, 'CLOUD_SETUP_REQUIRED', 'Configure Supabase on the laptop to pair this tablet.');
}

function notPaired() {
  return apiError(401, 'NOT_PAIRED', 'Pair this tablet from StudyDeck admin.');
}

export async function pairDevice(request: NextRequest) {
  try {
    const data = await readJson(request);
    const code = typeof data.code === 'string' ? data.code.trim().replace(/[ -]/g, '').toUpperCase() : '';
    const label = typeof data.label === 'string' ? data.label.trim() : 'StudyDeck tablet';
    if (!/^[A-F0-9]{16}$/.test(code) || !label || label.length > 60 || /[\u0000-\u001f\u007f]/.test(label)) {
      return apiError(400, 'INVALID_PAIRING', 'Enter the 16-character pairing code and a valid tablet name.');
    }
    const origin = gatewayOrigin(request);
    const config = supabaseConfig();
    if (!origin) return apiError(403, 'FORBIDDEN', 'Host is not allowed.');
    if (!config) return notConfigured();
    const client = gatewayClient(config);
    const secret = config.sessionSecret;
    const current = request.cookies.get(cookieName)?.value;
    if (isToken(current)) {
      const status = await client.rpc('studydeck_device_bootstrap', { p_token_hash: digest(secret, 'device', current) });
      if (status.error) return unavailable();
      if (status.data) return apiError(409, 'ALREADY_PAIRED', 'Unpair this tablet before pairing it again.');
    }
    const token = randomToken();
    const csrf = digest(secret, 'csrf-token', token);
    const { data: result, error } = await client.rpc('studydeck_pair_device', {
      p_code_hash: digest(secret, 'pair', code),
      p_token_hash: digest(secret, 'device', token),
      p_csrf_hash: digest(secret, 'csrf', csrf),
      p_label: label,
    });
    if (error || !object(result)) return unavailable();
    if (result.status === 'rate_limited') {
      const response = apiError(429, 'PAIRING_LIMIT', 'Too many pairing attempts. Try again in a minute.');
      response.headers.set('Retry-After', '60');
      return response;
    }
    if (result.status === 'invalid_code') return apiError(400, 'INVALID_CODE', 'That code is invalid, expired, or already used.');
    if (result.status !== 'paired') return unavailable();
    return deviceCookie(json({
      ok: true, deviceId: result.deviceId, devicePrefix: result.devicePrefix, label: result.label,
    }, 201), origin.startsWith('https://'), token);
  } catch (error) {
    return error instanceof RequestError ? apiError(error.status, error.code, error.message) : unavailable();
  }
}

export async function bootstrapDevice(request: NextRequest) {
  const config = supabaseConfig();
  if (!config) return notConfigured();
  const token = request.cookies.get(cookieName)?.value;
  if (!isToken(token)) return notPaired();
  try {
    const secret = config.sessionSecret;
    const { data, error } = await gatewayClient(config).rpc('studydeck_device_bootstrap', {
      p_token_hash: digest(secret, 'device', token),
    });
    if (error) return unavailable();
    if (!object(data)) return deviceCookie(notPaired(), gatewayOrigin(request)?.startsWith('https://') === true);
    return json({ ...data, csrf: digest(secret, 'csrf-token', token) });
  } catch {
    return unavailable();
  }
}

export async function logoutDevice(request: NextRequest) {
  const config = supabaseConfig();
  const secure = gatewayOrigin(request)?.startsWith('https://') === true;
  if (!config) return notConfigured();
  const token = request.cookies.get(cookieName)?.value;
  if (!isToken(token)) return deviceCookie(notPaired(), secure);
  const csrf = request.headers.get('x-studydeck-csrf') || '';
  if (!/^[a-f0-9]{64}$/.test(csrf) || !matchesSecret(csrf, digest(config.sessionSecret, 'csrf-token', token))) {
    return apiError(403, 'CSRF', 'The tablet session could not be verified.');
  }
  try {
    await readJson(request);
    const { data, error } = await gatewayClient(config).rpc('studydeck_logout_device', {
      p_token_hash: digest(config.sessionSecret, 'device', token),
      p_csrf_hash: digest(config.sessionSecret, 'csrf', csrf),
    });
    if (error) return unavailable();
    return deviceCookie(data === true ? json({ ok: true }) : notPaired(), secure);
  } catch (error) {
    return error instanceof RequestError ? apiError(error.status, error.code, error.message) : unavailable();
  }
}
