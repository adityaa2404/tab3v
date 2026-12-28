const scopes = {
  calendar: 'https://www.googleapis.com/auth/calendar.events.readonly',
  drive: 'https://www.googleapis.com/auth/drive.file',
  tasks: 'https://www.googleapis.com/auth/tasks.readonly',
};
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const sha = value => crypto.subtle.digest('SHA-256', encoder.encode(value));
const base64url = data => btoa(String.fromCharCode(...new Uint8Array(data)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const oauth = 'https://oauth2.googleapis.com/token';
const drive = 'https://www.googleapis.com/drive/v3/files';
const tasks = 'https://tasks.googleapis.com/tasks/v1';
const redirectPath = '/integrations/google/callback';

async function vault(secret, owner) {
  if (!/^[a-fA-F0-9]{64}$/.test(secret)) throw new Error('Missing encryption key');
  const key = await crypto.subtle.importKey('raw', bytes(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
  function params(iv, purpose) {
    return { name: 'AES-GCM', iv, additionalData: encoder.encode(owner + ':' + purpose) };
  }
  return {
    async seal(value, purpose) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt(params(iv, purpose), key, encoder.encode(value));
      return hex(iv) + hex(encrypted);
    },
    async open(value, purpose) {
      const data = bytes(value);
      const plain = await crypto.subtle.decrypt(params(data.slice(0, 12), purpose), key, data.slice(12));
      return new TextDecoder().decode(plain);
    },
  };
}

function calendarRange(input) {
  const { from, to } = input;
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 &&
    to > from && to - from <= 42 * 86400000 && to <= 8640000000000000;
}

async function list(provider, input, call) {
  const calendar = provider === 'calendar';
  const endpoint = calendar ? 'https://www.googleapis.com/calendar/v3/calendars/primary/events' : drive;
  const query = new URLSearchParams(calendar ? {
    singleEvents: 'true', orderBy: 'startTime', timeMin: new Date(input.from).toISOString(),
    timeMax: new Date(input.to).toISOString(), fields: 'nextPageToken,items(summary,start,end,location)',
    maxResults: '100',
  } : {
    q: 'trashed = false', spaces: 'drive', orderBy: 'modifiedTime desc',
    fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size)', pageSize: '100',
  });
  const items = [];
  for (let page = 0; page < 3; page++) {
    const result = await call(endpoint + '?' + query);
    const rows = calendar ? result.items : result.files;
    for (const row of rows || []) {
      if (calendar && row.start && row.end) {
        items.push({ name: row.summary || 'Busy', start: row.start.dateTime || row.start.date,
          end: row.end.dateTime || row.end.date, location: row.location || '', allDay: !!row.start.date });
      } else if (!calendar) {
        items.push({ id: row.id, name: row.name, mimeType: row.mimeType, modified: row.modifiedTime, size: row.size });
      }
    }
    if (!result.nextPageToken) return { status: 'connected', items };
    query.set('pageToken', result.nextPageToken);
  }
  return { status: 'connected', items, truncated: true };
}

async function listTasks(call) {
  const listQuery = new URLSearchParams({ maxResults: '20', fields: 'nextPageToken,items(id,title)' });
  const taskQuery = new URLSearchParams({
    maxResults: '100', showCompleted: 'true', showHidden: 'true', showAssigned: 'true',
    fields: 'nextPageToken,items(title,due,status)',
  });
  const result = await call(tasks + '/users/@me/lists?' + listQuery);
  const lists = result.items || [];
  const items = [];
  let truncated = Boolean(result.nextPageToken);
  for (let start = 0; start < lists.length; start += 5) {
    const batch = lists.slice(start, start + 5);
    const pages = await Promise.all(batch.map(list =>
      call(tasks + '/lists/' + encodeURIComponent(list.id) + '/tasks?' + taskQuery)));
    pages.forEach((page, index) => {
      truncated ||= Boolean(page.nextPageToken);
      for (const item of page.items || []) {
        if (!item.title) continue;
        items.push({
          name: item.title, due: item.due?.slice(0, 10) || '', list: batch[index].title,
          completed: item.status === 'completed',
        });
      }
    });
  }
  items.sort((a, b) => Number(a.completed) - Number(b.completed) ||
    (a.due || '9999').localeCompare(b.due || '9999') || a.name.localeCompare(b.name));
  return { status: 'connected', items: items.slice(0, 300), truncated: truncated || items.length > 300 };
}

// The gateway supplies the verified owner and a browser binding derived from its HttpOnly cookie.
export async function google(input, config, rpc, send = fetch) {
  const { owner, action, provider, binding, state, code } = input;
  const { clientId, clientSecret, encryptionKey, redirect } = config;
  if (!clientId || !clientSecret || !encryptionKey || !redirect) return { status: 'setup' };
  const callback = new URL(redirect);
  if (callback.pathname !== redirectPath || redirect !== callback.origin + redirectPath ||
      (callback.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(callback.hostname))) return { status: 'setup' };
  const box = await vault(encryptionKey, owner);
  const db = (method, service, data = {}) => rpc({
    p_owner: owner, p_action: method, p_provider: service, p_data: data,
  });
  const identity = { client_id: clientId, client_secret: clientSecret };
  async function token(fields) {
    const response = await send(oauth, { method: 'POST', body: new URLSearchParams({ ...identity, ...fields }) });
    const data = await response.json();
    if (data.error === 'invalid_grant') return null;
    if (!response.ok || !data.access_token) throw new Error('Google authorization unavailable');
    return data;
  }
  async function authorized(access, url, options = {}) {
    const response = await send(url, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + access } });
    if (!response.ok) throw new Error('Google request failed');
    return response.json();
  }
  if (action === 'status') return { status: 'ready', connections: await db('status', null), providers: Object.keys(scopes) };
  if (action === 'finish') {
    if (input.redirect !== redirect || !binding || !/^[\w-]{43}$/.test(state)) return { status: 'expired' };
    const hash = hex(await sha(state + binding));
    const flow = await db('consume', null, { hash });
    if (!flow) return { status: 'expired' };
    if (!code) return { status: 'cancelled' };
    const service = flow.provider;
    const result = await token({ code, grant_type: 'authorization_code', redirect_uri: redirect,
      code_verifier: await box.open(flow.verifier, hash) });
    const granted = (result?.scope || '').split(' ');
    if (!result || !granted.includes(scopes[service])) return { status: 'reauthorize' };
    const { sub } = await authorized(result.access_token, 'https://openidconnect.googleapis.com/v1/userinfo');
    if (!sub || typeof sub !== 'string') return { status: 'reauthorize' };
    let encrypted;
    if (result.refresh_token) {
      encrypted = await box.seal(result.refresh_token, service + ':' + sub);
    } else {
      const old = await db('get', service);
      if (old?.account !== sub || old.status !== 'connected' || old.version !== 1) return { status: 'reauthorize' };
      const previous = await token({ grant_type: 'refresh_token', refresh_token: await box.open(old.token, service + ':' + sub) });
      if (!previous || !previous.scope?.split(' ').includes(scopes[service])) return { status: 'reauthorize' };
      encrypted = old.token;
    }
    await db('save', service, { account: sub, scopes: granted, token: encrypted });
    return { status: 'connected', provider: service };
  }
  if (!Object.hasOwn(scopes, provider)) return { status: 'invalid' };
  if (action === 'begin') {
    if (!binding || input.redirect !== redirect) return { status: 'redirect' };
    const nonce = random();
    const hash = hex(await sha(nonce + binding));
    const verifier = random();
    const requested = ['openid', scopes[provider]];
    await db('begin', provider, { hash, verifier: await box.seal(verifier, hash), scopes: requested });
    const query = new URLSearchParams({
      client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: requested.join(' '),
      access_type: 'offline', prompt: 'select_account consent', state: nonce,
      code_challenge_method: 'S256', code_challenge: base64url(await sha(verifier)),
    });
    return { status: 'consent', url: 'https://accounts.google.com/o/oauth2/v2/auth?' + query };
  }
  if (action === 'disconnect') {
    await db('disconnect', provider);
    return { status: 'disconnected' };
  }
  if (action !== 'list' && !(action === 'create' && provider === 'drive')) return { status: 'invalid' };
  if (provider === 'calendar' && !calendarRange(input)) return { status: 'invalid' };
  const record = await db('get', provider);
  if (!record || record.status !== 'connected') return { status: record?.status || 'disconnected' };
  if (record.version !== 1) return { status: 'reauthorize' };
  const refresh = await box.open(record.token, provider + ':' + record.account);
  const access = await token({ grant_type: 'refresh_token', refresh_token: refresh });
  if (!access || (access.scope && !access.scope.split(' ').includes(scopes[provider]))) {
    await db('expired', provider, { token: record.token });
    return { status: 'reauthorize' };
  }
  const call = (url, options) => authorized(access.access_token, url, options);
  if (action === 'create') {
    // The file ID was generated by Drive for this admin form. Re-submitting cannot duplicate it.
    if (!/^[\w-]{10,200}$/.test(input.id) || !input.name || input.name.length > 120) return { status: 'invalid' };
    await call(drive + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: input.id, name: input.name, mimeType: 'text/plain' }) });
    return { status: 'created' };
  }
  if (input.reserveId && provider === 'drive') {
    const ids = await call(drive + '/generateIds?count=1&space=drive');
    return { status: 'reserved', id: ids.ids[0] };
  }
  return provider === 'tasks' ? listTasks(call) : list(provider, input, call);
}
