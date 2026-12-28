import type { NextRequest } from 'next/server';
import { bootstrapDevice } from '../../../../src/server/device';
import { google } from '../../../../src/server/google';
import { adminOrigin, gatewayOrigin, json, object, apiError } from '../../../../src/server/request';
import { supabaseConfig } from '../../../../src/server/supabase';

export async function GET(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  const origin = gatewayOrigin(request);
  if (!origin || !['calendar', 'drive', 'tasks'].includes(provider)) return apiError(404, 'UNKNOWN', 'Unknown service.');
  const session = await bootstrapDevice(request);
  if (!session.ok) return session;
  const device = await session.json();
  if (typeof device.ownerId !== 'string') return apiError(401, 'NOT_PAIRED', 'Pair this tablet first.');
  const status = device.integrations?.[provider];
  if (status !== 'connected') return json({ status: status === 'reauthorize' ? status : 'disconnected' });
  const secure = !!adminOrigin(request);
  if (!secure && provider !== 'calendar') return json({ status: 'private' });
  const query = request.nextUrl.searchParams;
  const from = Number(query.get('from'));
  const to = Number(query.get('to'));
  if (provider === 'calendar' && (!query.has('from') || !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) || from < 0 || to <= from || to - from > 42 * 86400000)) {
    return apiError(400, 'RANGE', 'Choose up to six weeks.');
  }
  const result = await google(supabaseConfig()!, device.ownerId, { action: 'list', provider, from, to });
  if (result.status !== 'connected' || !Array.isArray(result.items)) {
    if (result.status === 'reauthorize' || result.status === 'disconnected') return json({ status: result.status });
    return apiError(503, 'UNAVAILABLE', 'Google is temporarily unavailable.');
  }
  const items = result.items.filter(object).map(item => provider === 'calendar' ? {
    name: secure ? item.name : 'Busy', location: secure ? item.location : '',
    start: item.start, end: item.end, allDay: item.allDay,
  } : provider === 'tasks' ? {
    name: item.name, due: item.due, list: item.list, completed: item.completed === true,
  } : {
    id: item.id, name: item.name, modified: item.modified, mimeType: item.mimeType, size: item.size,
  });
  return json({ status: 'connected', items, truncated: result.truncated === true });
}
