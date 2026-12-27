import type { SupabaseConfig } from './supabase';
import { object } from './request';

export const callbackPath = '/integrations/google/callback';

export async function google(config: SupabaseConfig, owner: string, params: object): Promise<Record<string, unknown>> {
  const credential = process.env.EDGE_S2S_CREDENTIAL?.trim();
  if (!credential || credential.length < 32) return { status: 'setup' };
  try {
    const response = await fetch(config.url + '/functions/v1/google-connect', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(24000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
      body: JSON.stringify({ ...params, owner }),
    });
    if (response.ok) {
      const data: unknown = await response.json();
      if (object(data) && typeof data.status === 'string') return data;
    }
  } catch {
    // Keep upstream details and credentials out of diagnostics.
  }
  return { status: 'unavailable' };
}
