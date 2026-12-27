import { google } from './google.mjs';
import { timingSafeEqual } from 'node:crypto';

// Deno runs this entry point in Supabase. Only the gateway may assert an owner.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};
const env = (name: string) => Deno.env.get(name)?.trim() || '';
const reply = (status: string, code: number) => Response.json({ status }, { status: code });
const encoder = new TextEncoder();

Deno.serve(async request => {
  const secret = env('EDGE_S2S_CREDENTIAL');
  const expected = encoder.encode('Bearer ' + secret);
  const supplied = encoder.encode(request.headers.get('authorization') || '');
  if (request.method !== 'POST' || secret.length < 32 || supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)) return reply('denied', 403);
  try {
    const input = await request.json();
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.owner)) return reply('denied', 403);
    const key = env('SUPABASE_SERVICE_ROLE_KEY');
    async function rpc(params: object) {
      const response = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/studydeck_google', {
        method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(params), signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Integration storage unavailable');
      return response.json();
    }
    const result = await google(input, {
      clientId: env('GOOGLE_CLIENT_ID'), clientSecret: env('GOOGLE_CLIENT_SECRET'),
      encryptionKey: env('GOOGLE_TOKEN_ENCRYPTION_KEY'), redirect: env('GOOGLE_REDIRECT_URI'),
    }, rpc, (url: RequestInfo | URL, options?: RequestInit) =>
      fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(6500) }));
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return reply('unavailable', 502);
  }
});
