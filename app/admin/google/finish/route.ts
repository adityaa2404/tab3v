import { NextRequest, NextResponse } from 'next/server';
import { adminOrigin, readRequestText } from '../../../../src/server/request';
import { adminClient, supabaseConfig } from '../../../../src/server/supabase';
import { isToken } from '../../../../src/server/session-secrets';
import { callbackPath, google } from '../../../../src/server/google';

const headers = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
function failure(message: string) {
  return new NextResponse('<p>' + message + '</p><a href="/admin">Return to StudyDeck Admin</a>', { status: 400, headers });
}

export async function POST(request: NextRequest) {
  const origin = adminOrigin(request);
  const config = supabaseConfig();
  const binding = request.cookies.get('studydeck-admin-form')?.value;
  if (!config || !origin || request.headers.get('origin') !== origin || !isToken(binding)) {
    return failure('Sign in and start the connection again.');
  }
  let fields;
  try {
    fields = new URLSearchParams(await readRequestText(request, 'application/x-www-form-urlencoded', 4096));
  } catch {
    return failure('Invalid Google response.');
  }
  const state = fields.get('state');
  if (!isToken(state)) return failure('This Google connection request is invalid.');
  const auth = adminClient(request, config, origin.startsWith('https://'));
  const { data, error } = await auth.client.auth.getUser();
  if (error || !data.user) return auth.apply(failure('Sign in and start the connection again.'));
  const result = await google(config, data.user.id, {
    action: 'finish', redirect: origin + callbackPath, code: fields.get('code'), state, binding,
  });
  if (result.status === 'connected') return auth.apply(new NextResponse(null, {
    status: 303, headers: { Location: '/admin', 'Cache-Control': 'private, no-store' },
  }));
  const message = result.status === 'cancelled' ? 'Google consent was cancelled.'
    : result.status === 'expired' ? 'The request expired or was already used.'
    : 'Google could not connect. Check the requested permissions and try again.';
  return auth.apply(failure(message));
}
