import { NextRequest, NextResponse } from 'next/server';
import { adminOrigin, object, readRequestText, RequestError } from '../../src/server/request';
import { digest, isToken, matchesSecret, newPairingCode, randomToken } from '../../src/server/session-secrets';
import { adminClient, adminSessionName, supabaseConfig, type SupabaseConfig } from '../../src/server/supabase';
import { callbackPath, google } from '../../src/server/google';

export const runtime = 'nodejs';

const formCookie = 'studydeck-admin-form';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function escape(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

function page(content: string, status = 200) {
  return new NextResponse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>StudyDeck Admin</title><link rel="stylesheet" href="/admin/console.css"></head>
<body><main><h1>StudyDeck Admin</h1>${content}</main></body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

function withFormToken(response: NextResponse, token: string, secure: boolean) {
  response.cookies.set(formCookie, token, {
    path: '/admin', httpOnly: true, sameSite: 'strict', secure, maxAge: 3600,
  });
  return response;
}

function form(action: string, token: string, body: string) {
  return `<form method="post" action="/admin">
    <input type="hidden" name="action" value="${action}">
    <input type="hidden" name="csrf" value="${escape(token)}">${body}</form>`;
}

function notice(message?: string) {
  return message ? `<p class="notice" role="status">${escape(message)}</p>` : '';
}

function signIn(token: string, message?: string, status = 200) {
  return page(`<section><h2>Sign in</h2>
    <p>Use your StudyDeck Supabase account on this computer.</p>${notice(message)}
    ${form('login', token, `<label>Email <input name="email" type="email" autocomplete="username" maxlength="254" required></label>
    <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
    <button>Sign in</button>`)}</section>`, status);
}

function noConfiguration() {
  return page('<section><h2>Cloud setup required</h2><p>Configure the StudyDeck Supabase project in <code>.env.local</code> and restart the gateway.</p></section>', 503);
}

function denied() {
  return page('<section><h2>Request denied</h2><p>Open StudyDeck Admin on the laptop and try again.</p></section>', 403);
}

function redirectToAdmin() {
  return new NextResponse(null, { status: 303, headers: { Location: '/admin', 'Cache-Control': 'private, no-store' } });
}

type Device = {
  id: string;
  label: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
};

function isDevice(data: unknown): data is Device {
  return object(data) && typeof data.id === 'string' && uuid.test(data.id) &&
    typeof data.label === 'string' && typeof data.last_seen_at === 'string' && typeof data.expires_at === 'string' &&
    (data.revoked_at === null || typeof data.revoked_at === 'string');
}

function deviceCard(device: Device, token: string) {
  const id = `<input type="hidden" name="deviceId" value="${escape(device.id)}">`;
  const state = device.revoked_at ? 'Revoked' : Date.parse(device.expires_at) <= Date.now() ? 'Expired' : 'Active';
  const seen = new Date(device.last_seen_at).toLocaleString('en-IN');
  const actions = state === 'Active'
    ? `<div class="actions">
        ${form('rename', token, `${id}<label>Tablet name <input name="label" value="${escape(device.label)}" maxlength="60" required></label><button>Rename</button>`)}
        <details><summary>Revoke access</summary><p>This tablet will need a new pairing code.</p>
          ${form('revoke', token, `${id}<button>Revoke tablet</button>`)}</details></div>`
    : '';
  return `<article><h3>${escape(device.label)}</h3><p>${state} · Last seen ${escape(seen)}</p>${actions}</article>`;
}

type AdminClient = ReturnType<typeof adminClient>['client'];

async function googlePanel(config: SupabaseConfig, owner: string, token: string, origin: string) {
  const result = await google(config, owner, { action: 'status' });
  if (!object(result.connections)) {
    return `<p>${result.status === 'setup' ? 'Google setup required' : 'Google service unavailable'}.
      Check the google-connect function and secrets. Register this Google redirect URI</p>
      <code>${escape(origin + callbackPath)}</code>`;
  }
  const connections = result.connections;
  const services = {
    calendar: { name: 'Calendar', detail: 'Read events on your primary calendar.' },
    drive: { name: 'Drive', detail: 'See files created or shared with StudyDeck. A new connection may have an empty list.' },
    tasks: { name: 'Tasks', detail: 'Show the tasks and lists from Google Tasks on the tablet.' },
  };
  return Object.entries(services).map(([provider, { name, detail }]) => {
    if (provider === 'tasks' && (!Array.isArray(result.providers) || !result.providers.includes('tasks'))) {
      return '<article><h3>Google Tasks</h3><p>Google Tasks server setup is pending.</p></article>';
    }
    const state = connections[provider];
    const label = state === 'connected' ? 'Connected' : state === 'reauthorize' ? 'Consent expired' : 'Disconnected';
    const action = state === 'connected' ? 'Change ' + name + ' account' : 'Connect ' + name;
    return `<article><h3>Google ${name} · ${label}</h3><p>${detail}</p><div class="actions">
      ${form('connect-' + provider, token, '<button>' + action + '</button>')}
      ${state === 'connected' && provider === 'drive' ? form('prepare-file', token, '<button>Create text file</button>') : ''}
      ${state ? form('disconnect-' + provider, token, '<button>Disconnect ' + name + '</button>') : ''}
      </div></article>`;
  }).join('') + '<p>Disconnect removes the saved connection. Revoking StudyDeck access in your Google Account can disconnect all Google services.</p>';
}

async function dashboard(client: AdminClient, token: string, email: string, options: {
  integrations?: string;
  message?: string;
  code?: string;
  status?: number;
} = {}) {
  const result = await client.rpc('studydeck_devices');
  const devices = Array.isArray(result.data) ? result.data.filter(isDevice) : [];
  const formatted = options.code?.match(/.{4}/g)?.join('-');
  const deviceList = result.error ? '<p>Tablet list unavailable.</p>'
    : devices.length ? devices.map((device) => deviceCard(device, token)).join('') : '<p>No tablets paired yet.</p>';
  return page(`
    <div class="account"><p>${escape(email)}</p>${form('logout', token, '<button>Sign out</button>')}</div>
    ${notice(options.message)}
    <section><h2>Pair a tablet</h2>
      <p>Open StudyDeck on the tablet and choose Pair tablet. Each code works once and expires after five minutes.</p>
      ${formatted ? `<output class="pair-code" aria-label="Pairing code">${escape(formatted)}</output>` : ''}
      ${form('issue', token, '<button>Generate pairing code</button>')}</section>
    <section><h2>Tablets</h2>${deviceList}</section>
    ${options.integrations ? '<section><h2>Google connections</h2>' + options.integrations + '</section>' : ''}`, options.status || (result.error ? 503 : 200));
}

export async function GET(request: NextRequest) {
  const origin = adminOrigin(request);
  if (!origin) return denied();
  const config = supabaseConfig();
  if (!config) return noConfiguration();
  const secure = origin.startsWith('https://');
  const existing = request.cookies.get(formCookie)?.value;
  const token = isToken(existing) ? existing : randomToken();
  if (!request.cookies.getAll().some(({ name }) => name === adminSessionName || name.startsWith(adminSessionName + '.'))) {
    return withFormToken(signIn(token), token, secure);
  }
  const auth = adminClient(request, config, secure);
  const { data, error } = await auth.client.auth.getUser();
  if (error || !data.user) {
    return auth.apply(withFormToken(signIn(token, 'Sign in to manage tablets.'), token, secure));
  }
  const seed = await auth.client.rpc('studydeck_initialize_owner', { p_timezone: config.timezone });
  if (seed.error) {
    return auth.apply(withFormToken(page('<p>StudyDeck could not initialize this account.</p>', 503), token, secure));
  }
  const integrations = await googlePanel(config, data.user.id, token, origin);
  return auth.apply(withFormToken(await dashboard(auth.client, token, data.user.email || 'Signed in', { integrations }), token, secure));
}

export async function POST(request: NextRequest) {
  const origin = adminOrigin(request);
  if (!origin || request.headers.get('origin') !== origin) return denied();
  const config = supabaseConfig();
  if (!config) return noConfiguration();
  const secure = origin.startsWith('https://');
  let fields: URLSearchParams;
  try {
    fields = new URLSearchParams(await readRequestText(request, 'application/x-www-form-urlencoded', 4096));
  } catch (error) {
    return page('<p>Invalid admin request.</p>', error instanceof RequestError ? error.status : 400);
  }
  const csrf = fields.get('csrf');
  const token = request.cookies.get(formCookie)?.value;
  if (!isToken(token) || !isToken(csrf) || !matchesSecret(token, csrf)) return denied();

  const auth = adminClient(request, config, secure);
  const action = fields.get('action');
  if (action === 'login') {
    const email = fields.get('email')?.trim() || '';
    const password = fields.get('password') || '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 1024) {
      return signIn(token, 'Enter a valid email and password.', 400);
    }
    const result = await auth.client.auth.signInWithPassword({ email, password });
    const response = result.error || !result.data.session
      ? signIn(token, 'Sign-in failed. Check your account details and connection.', 401)
      : withFormToken(redirectToAdmin(), randomToken(), secure);
    return auth.apply(response);
  }

  const { data, error } = await auth.client.auth.getUser();
  if (error || !data.user) return auth.apply(signIn(token, 'Sign in to manage tablets.', 401));
  const integration = /^(connect|disconnect)-(calendar|drive|tasks)$/.exec(action || '');
  if (integration || action === 'prepare-file' || action === 'create-file') {
    const provider = integration ? integration[2] : 'drive';
    const operation = integration ? (integration[1] === 'connect' ? 'begin' : 'disconnect')
      : action === 'prepare-file' ? 'list' : 'create';
    const result = await google(config, data.user.id, {
      action: operation, provider, redirect: origin + callbackPath, binding: token,
      reserveId: action === 'prepare-file', name: fields.get('name')?.trim(), id: fields.get('file'),
    });
    if (result.status === 'consent' && typeof result.url === 'string' &&
        result.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')) {
      return auth.apply(new NextResponse(null, { status: 303, headers: {
        Location: result.url, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      } }));
    }
    if (result.status === 'reserved' && typeof result.id === 'string') {
      return auth.apply(page(`<section><h2>New Google Drive text file</h2>
        ${form('create-file', token, `<input type="hidden" name="file" value="${escape(result.id)}">
          <label>File name <input required maxlength="120" name="name" value="Study notes.txt"></label>
          <button>Create in Google Drive</button>`)}<a href="/admin">Cancel</a></section>`));
    }
    if (result.status === 'disconnected' || result.status === 'created') return auth.apply(redirectToAdmin());
    const detail = result.status === 'redirect' ? 'Register this exact redirect URI and set GOOGLE_REDIRECT_URI to ' + origin + callbackPath
      : 'Google is unavailable. Check setup and reconnect in Admin.';
    return auth.apply(page(`<p>${escape(detail)}</p><a href="/admin">Back to Admin</a>`, 503));
  }
  if (action === 'logout') {
    const result = await auth.client.auth.signOut({ scope: 'local' });
    const response = result.error ? page('<p>Sign-out is temporarily unavailable.</p>', 503)
      : withFormToken(redirectToAdmin(), randomToken(), secure);
    return auth.apply(response);
  }
  if (action === 'issue') {
    const code = newPairingCode();
    const issued = await auth.client.rpc('studydeck_issue_pairing', {
      p_code_hash: digest(config.sessionSecret, 'pair', code), p_timezone: config.timezone,
    });
    const outcome: unknown = issued.data;
    if (!issued.error && object(outcome) && outcome.status === 'issued') {
      return auth.apply(await dashboard(auth.client, token, data.user.email || 'Signed in', { code }));
    }
    const limited = object(outcome) && outcome.status === 'rate_limited';
    return auth.apply(await dashboard(auth.client, token, data.user.email || 'Signed in', {
      message: limited ? 'Wait before issuing another code.' : 'The pairing code could not be created.',
      status: limited ? 429 : 503,
    }));
  }
  const deviceId = fields.get('deviceId') || '';
  const label = fields.get('label')?.trim() || '';
  if (!uuid.test(deviceId) || (action !== 'rename' && action !== 'revoke') ||
      (action === 'rename' && (!label || label.length > 60 || /[\u0000-\u001f\u007f]/.test(label)))) {
    return auth.apply(page('<p>Invalid tablet or action.</p>', 400));
  }
  const result = action === 'rename'
    ? await auth.client.rpc('studydeck_rename_device', { p_device_id: deviceId, p_label: label })
    : await auth.client.rpc('studydeck_revoke_device', { p_device_id: deviceId });
  if (result.error) return auth.apply(page('<p>The tablet could not be updated.</p>', 503));
  return auth.apply(result.data === true ? redirectToAdmin() : page('<p>Tablet not found.</p>', 404));
}
