import { NextRequest, NextResponse } from 'next/server';
import { adminOrigin } from '../../../../src/server/request';
import { randomToken } from '../../../../src/server/session-secrets';

const headers = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
function failure(message: string) {
  return new NextResponse('<p>' + message + '</p><a href="/admin">Return to StudyDeck Admin</a>', { status: 400, headers });
}

// The cross-site return does not carry Strict admin cookies. Start a same-site
// navigation to verify that the original signed-in browser completed consent.
export function GET(request: NextRequest) {
  if (!adminOrigin(request)) return failure('Open the registered StudyDeck address.');
  const nonce = randomToken();
  return new NextResponse(`<!doctype html><title>StudyDeck · Google</title>
    <form method="post" action="/admin/google/finish"><input type="hidden" name="state"><input type="hidden" name="code">
    <button>Finish Google connection</button></form>
    <script nonce="${nonce}">
      const query = new URLSearchParams(location.search);
      history.replaceState(null, '', location.pathname);
      const form = document.forms[0];
      form.elements.state.value = query.get('state') || '';
      form.elements.code.value = query.has('error') ? '' : query.get('code') || '';
      form.submit();
    </script>`, { headers: { ...headers, 'Content-Security-Policy':
      headers['Content-Security-Policy'] + "; script-src 'nonce-" + nonce + "'" } });
}
