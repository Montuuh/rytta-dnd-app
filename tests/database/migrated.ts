import type { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { reach } from './kept.ts'

// RYT-286: a database with the project's migrations, for every suite of this folder. See kept.ts for why it
// is ready at once.

const folder = 'supabase/migrations'

const migrations = readdirSync(folder)
  .filter((file) => file.endsWith('.sql'))
  .sort()
const sqlOf = (file: string) => readFileSync(`${folder}/${file}`, 'utf8')
const between = (from?: string, until?: string) =>
  migrations.filter((file) => (!from || file >= from) && (!until || file < until)).map(sqlOf)
const preSql = () =>
  withExposureSql(
    etlCommand(['--apply']).query,
    readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
  )

type StandIns = {
  /** The columns of auth.users: those the first migrations knew, also the app's metadata, or the dates too. */
  users?: 'short' | 'metadata' | 'full'
  service?: boolean
  publication?: boolean
  /** 'short' is the table of files before they had an owner. */
  storage?: 'short' | 'full' | false
  /** Who else reads auth. */
  readers?: string
  more?: string
}
const usersColumns = {
  short: `raw_user_meta_data jsonb default '{}'`,
  metadata: `raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}'`,
  full: `raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
    created_at timestamptz, last_sign_in_at timestamptz`,
}

/** What Supabase gives a project before its first migration, as far as the migrations use it. */
export const standIns = ({
  users = 'full',
  service = true,
  publication = true,
  storage = 'full',
  readers = 'authenticated, anon',
  more = '',
}: StandIns = {}) => `create role anon; create role authenticated;
  ${service ? 'create role service_role;' : ''}
  create schema auth;
  create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, ${usersColumns[users]});
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to ${readers}; grant execute on function auth.uid() to ${readers};
  ${publication ? 'create publication supabase_realtime;' : ''}
  ${
    storage
      ? `create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text${storage === 'full' ? ', owner uuid, metadata jsonb' : ''});
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated, anon;
  grant select, insert, delete on storage.objects to authenticated;`
      : ''
  }
  ${more}`

/** The tables of Supabase's OAuth server that the connections with an AI read. */
export const oauthTables = `create table auth.oauth_clients(id uuid primary key, client_name text, redirect_uris text, deleted_at timestamptz);
  create table auth.oauth_authorizations(id uuid primary key default gen_random_uuid(), authorization_id text unique,
    client_id uuid, user_id uuid, redirect_uri text, resource text, status text, expires_at timestamptz);
  create table auth.oauth_consents(id uuid primary key, user_id uuid, client_id uuid, scopes text,
    granted_at timestamptz, revoked_at timestamptz);`

type Wanted = {
  /** What Supabase gives, when the suite needs something else than `standIns()`. */
  on?: string
  /** Stops before this migration: the suite writes what was there and goes on with `copyPre` and `migrate`. */
  until?: string
  /** PRE is copied before this migration, so that both environments receive it and all that follow. */
  preBefore?: string
}

/** A database of the suite's own with the migrations of the project, as `postgres` and with no data. */
export const migrated = ({ on = standIns(), until, preBefore }: Wanted = {}) =>
  reach([
    on,
    ...between(undefined, preBefore ?? until),
    ...(preBefore ? [preSql(), ...between(preBefore, until)] : []),
  ])

/** Copies production to PRE, as `npm run pre:sync` does. */
export const copyPre = (db: PGlite) => db.exec(preSql())

/** Applies the migrations from one on. */
export async function migrate(db: PGlite, from: string, until?: string) {
  for (const sql of between(from, until)) await db.exec(sql)
}

/** The migration after one, for a suite that applies that one itself. */
export const following = (file: string) => migrations.find((name) => name > file) ?? '~'
