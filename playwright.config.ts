import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const url = 'http://127.0.0.1:3120';

export default defineConfig({
  testDir: './tests/browser',
  workers: 2,
  use: {
    baseURL: url,
    browserName: 'chromium',
    channel: process.env.STUDYDECK_BROWSER_CHANNEL || undefined,
    hasTouch: true,
  },
  webServer: [{
    command: 'node tests/browser/supabase-fixture.mjs',
    url: 'http://127.0.0.1:3121/health',
  }, {
    command: 'npm run start -- --port 3120',
    url: url + '/api/health',
    env: {
      NEXT_TELEMETRY_DISABLED: '1',
      EDGE_S2S_CREDENTIAL: 'loopback-google-browser-fixture-only',
      APP_ENABLE_DIAGNOSTIC_REPORTS: 'true',
      APP_DIAGNOSTIC_TEST_OUTPUT: 'true',
      SUPABASE_URL: 'http://127.0.0.1:3121',
      SUPABASE_PUBLISHABLE_KEY: 'fixture-publishable-key',
      SUPABASE_SECRET_KEY: 'fixture-service-key',
      APP_SESSION_SECRET: randomBytes(32).toString('hex'),
      APP_PUBLIC_ORIGIN: '',
      APP_TIMEZONE: 'Asia/Kolkata',
    },
  }],
});
