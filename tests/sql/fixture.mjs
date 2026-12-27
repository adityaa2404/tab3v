import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const alice = 'aaaaaaaa-0000-4000-8000-000000000001';
export const bob = 'bbbbbbbb-0000-4000-8000-000000000002';

export async function createTestDatabase() {
  const db = new PGlite();
  const migrations = new URL('../../supabase/migrations/', import.meta.url);
  try {
    // Reproduce the Supabase roles and user claim in a disposable PostgreSQL database.
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      grant usage on schema auth to anon, authenticated, service_role;
    `);
    for (const name of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(name, migrations), 'utf8'));
    }
    await db.query('insert into auth.users values ($1), ($2)', [alice, bob]);
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
