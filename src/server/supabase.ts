import { createClient } from '@supabase/supabase-js';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { NextRequest, NextResponse } from 'next/server';

export function supabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  const sessionSecret = process.env.APP_SESSION_SECRET?.trim();
  if (!url || !publishableKey || !secretKey || !sessionSecret || Buffer.byteLength(sessionSecret) < 32 ||
      publishableKey === secretKey || publishableKey.startsWith('sb_secret_')) return null;
  try {
    const parsed = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if ((parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) ||
        parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    return {
      url: parsed.origin, publishableKey, secretKey, sessionSecret,
      timezone: process.env.APP_TIMEZONE?.trim() || 'Asia/Kolkata',
    };
  } catch {
    return null;
  }
}

export type SupabaseConfig = NonNullable<ReturnType<typeof supabaseConfig>>;

// Bound upstream calls so the legacy client can finish its request on slow Wi-Fi.
const upstreamFetch: typeof fetch = (input, init) => fetch(input, {
  ...init,
  cache: 'no-store',
  signal: init?.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(6500)])
    : AbortSignal.timeout(6500),
});

export function gatewayClient(config: SupabaseConfig) {
  return createClient(config.url, config.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: upstreamFetch },
  });
}

export const adminSessionName = 'studydeck-admin';

export function adminClient(request: NextRequest, config: SupabaseConfig, secure: boolean) {
  const sessionCookies: CookieOptions = { path: '/admin', httpOnly: true, sameSite: 'strict', secure };
  const pending = new Map<string, { value: string; options: CookieOptions }>();
  const headers = new Headers();
  const client = createServerClient(config.url, config.publishableKey, {
    cookieOptions: { name: adminSessionName, ...sessionCookies },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items, cacheHeaders) {
        for (const { name, value, options } of items) {
          request.cookies.set(name, value);
          pending.set(name, { value, options });
        }
        for (const [name, value] of Object.entries(cacheHeaders)) headers.set(name, value);
      },
    },
    global: { fetch: upstreamFetch },
  });
  return {
    client,
    apply(response: NextResponse) {
      headers.forEach((value, name) => response.headers.set(name, value));
      for (const [name, { value, options }] of pending) {
        response.cookies.set(name, value, { ...options, ...sessionCookies });
      }
      return response;
    },
  };
}
