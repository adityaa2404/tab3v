import { randomBytes } from 'node:crypto';
import cities from './cities.json';
import type { NextRequest } from 'next/server';
import { bootstrapDevice } from './device';
import { apiError, json, object, gatewayOrigin } from './request';

const cooldowns = new Map<string, number>();

function privateGateway(request: NextRequest) {
  return process.env.APP_ALLOW_INSECURE_LAN === 'true' &&
    process.env.APP_ALLOWED_HOSTS?.split(',').includes(request.headers.get('host') || '') &&
    gatewayOrigin(request)?.startsWith('http://');
}

async function access(request: NextRequest, operation: string, interval: number) {
  // The private laptop supplies a fixed, anonymous test payload. Keep one cooldown
  // for the gateway, independent of cookies, pairing and caller-controlled nonces.
  if (operation === 'download' && privateGateway(request)) {
    return cooldown('download:lan', interval);
  }
  const session = await bootstrapDevice(request);
  if (!session.ok) return session;
  const { deviceId } = await session.json();
  if (!deviceId) return apiError(401, 'NOT_PAIRED', 'Pair your tablet first.');
  return cooldown(operation + ':' + deviceId, interval);
}

function cooldown(key: string, interval: number) {
  const now = Date.now();
  for (const [key, expires] of cooldowns) {
    if (expires <= now) cooldowns.delete(key);
  }
  const until = cooldowns.get(key);
  if (until) {
    const response = apiError(429, 'COOLDOWN', 'Please wait before measuring again.');
    response.headers.set('Retry-After', String(Math.ceil((until - now) / 1000)));
    return response;
  }
  cooldowns.set(key, now + interval);
  return null;
}

export async function download(request: NextRequest) {
  const error = await access(request, 'download', 30000);
  if (error) return error;
  const size = 512 * 1024;
  return new Response(randomBytes(size), { headers: {
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(size),
    'Cache-Control': 'private, no-store, no-transform',
    'Content-Encoding': 'identity',
    'X-Content-Type-Options': 'nosniff',
  } });
}

type Reading = { time: string, [key: string]: string | number };
const readings = new Map<string, { at: number, data: Reading }>();

async function readSource(location: string, air: boolean) {
  const key = (air ? 'air:' : 'weather:') + location;
  const prior = readings.get(key);
  const age = prior ? Date.now() - prior.at : Infinity;
  if (prior && age < (air ? 30 : 15) * 60000) return { ...prior.data, stale: false };
  const url = new URL(air ? 'https://air-quality-api.open-meteo.com/v1/air-quality'
    : 'https://api.open-meteo.com/v1/forecast');
  url.search = location;
  url.searchParams.set('current', air ? 'us_aqi' : 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day');
  if (!air) url.searchParams.set('daily', 'sunrise,sunset');
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4500), redirect: 'error', cache: 'no-store' });
    if (!response.ok) throw new Error('Unavailable');
    const result = await response.json();
    const current = result?.current;
    if (!object(current) || typeof current.time !== 'string') throw new Error('Missing observation');
    const data: Reading = { time: current.time };
    if (air) {
      if (typeof current.us_aqi !== 'number' || current.us_aqi < 0) throw new Error('Missing AQI');
      data.aqi = Math.round(current.us_aqi);
      data.category = ['Good', 'Moderate', 'Unhealthy for sensitive groups', 'Unhealthy', 'Very unhealthy', 'Hazardous']
        [[50, 100, 150, 200, 300].filter(limit => Number(data.aqi) > limit).length];
    } else {
      if (typeof current.temperature_2m !== 'number' || typeof current.relative_humidity_2m !== 'number') {
        throw new Error('Missing weather');
      }
      data.temperature = current.temperature_2m;
      data.humidity = current.relative_humidity_2m;
      if (typeof current.wind_speed_10m === 'number' && current.wind_speed_10m >= 0) {
        data.wind = Math.round(current.wind_speed_10m);
      }
      const code = current.weather_code;
      const daylight = current.is_day === 1;
      if (typeof code === 'number') {
        if (code === 0 || code === 1) data.icon = daylight ? 'sun' : 'moon';
        else if (code === 2) data.icon = daylight ? 'partly' : 'cloud';
        else if (code === 3) data.icon = 'cloud';
        else if (code === 45 || code === 48) data.icon = 'fog';
        else if ([71, 73, 75, 77, 85, 86].includes(code)) data.icon = 'snow';
        else if ([95, 96, 99].includes(code)) data.icon = 'storm';
        else if (code >= 51 && code <= 82) data.icon = 'rain';
      }
      if (data.icon) {
        const descriptions: Record<string, string> = {
          sun: 'Clear', moon: 'Clear night', partly: 'Partly cloudy', cloud: 'Overcast', fog: 'Fog',
          snow: 'Snow', storm: 'Storm', rain: 'Rain',
        };
        data.condition = descriptions[data.icon] || 'Cloudy';
      }
      for (const field of ['sunrise', 'sunset']) {
        const time = result.daily?.[field]?.[0];
        if (typeof time === 'string') data[field] = time;
      }
    }
    if (readings.size >= 64) readings.delete(readings.keys().next().value!);
    readings.set(key, { at: Date.now(), data });
    return { ...data, stale: false };
  } catch {
    return prior && age < 86400000 ? { ...prior.data, stale: true } : null;
  }
}

export async function environment(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const city = query.get('city') || '';
  const preset = Object.hasOwn(cities, city) && !query.has('lat') && !query.has('lon');
  // Public city-centre observations are available on the explicitly enabled private gateway.
  // Arbitrary coordinates and hosted gateways still require a paired device.
  if (!preset || !privateGateway(request)) {
    const error = await access(request, 'environment', 5000);
    if (error) return error;
  }
  if (city && !preset) return apiError(400, 'CITY', 'Choose a supported city.');
  const [lat, lon] = preset ? cities[city as keyof typeof cities].map(String) :
    [query.get('lat')?.trim(), query.get('lon')?.trim()];
  if (!lat || !lon || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180)) {
    return apiError(400, 'COORDINATES', 'Provide a valid latitude and longitude.');
  }
  const location = new URLSearchParams({
    latitude: Number(lat).toFixed(2), longitude: Number(lon).toFixed(2),
    timezone: 'Asia/Kolkata', forecast_days: '1',
  }).toString();
  const results = await Promise.allSettled([readSource(location, false), readSource(location, true)]);
  const [weather, air] = results.map(result => result.status === 'fulfilled' ? result.value : null);
  return json({ weather, air });
}
