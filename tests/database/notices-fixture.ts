import { PGlite } from '@electric-sql/pglite'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import type { Claimed, Settlement, VapidKeys } from '../../supabase/functions/_shared/push/types.ts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-264: what the three notice suites share. auth.sessions, schema net and schema vault are stand-ins:
// net.http_post writes down each wake in net.calls, and vault keeps the secret as it is.
export const files = {
  notices: '20270227120000_notices.sql',
  observers: '20270227130000_notices_observers.sql',
  account: '20270227140000_notices_account_data.sql',
}
export const schemas = ['public', 'pre'] as const
export type Schema = (typeof schemas)[number]
export type Row = Record<string, unknown>
export type Kind = 'turn' | 'gift' | 'next' | 'join'
export type Device = { id: string; switches: Record<Kind, boolean>; muted_until: string | null }
export type Notice = {
  kind: string
  state: string
  reason: string | null
  user_id: string
  event_key: string
  facts: Row
  wait: number
  expires: string
}
export type Next = { id: string; revision: number; day_revision: number; starts_at: string }

export const priv = (s: Schema) => (s === 'pre' ? 'pre_private' : 'private')
export const sqlOf = (file: string) => readFileSync(`supabase/migrations/${file}`, 'utf8')
export const all: Record<Kind, boolean> = { turn: true, gift: true, next: true, join: true }

export const keyPair = (): VapidKeys => {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'jwk',
  })
  const half = (value: unknown) => Buffer.from(String(value), 'base64url')
  return {
    publicKey: Buffer.concat([Buffer.from([4]), half(jwk.x), half(jwk.y)]).toString('base64url'),
    privateJwk: { kty: 'EC', crv: 'P-256', x: jwk.x!, y: jwk.y!, d: jwk.d! },
  }
}
export const endpoint = () =>
  `https://fcm.googleapis.com/fcm/send/${randomBytes(24).toString('base64url')}`
export const p256dh = () => Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url')
export const authKey = () => randomBytes(16).toString('base64url')

export async function openNotices() {
  const db = new PGlite()
  const keys: Record<Schema, VapidKeys> = { public: keyPair(), pre: keyPair() }
  const emails = new Map<string, string>()
  const sessions = new Map<string, string>()
  /** How the migrations leave the gates, before the suite opens production. */
  const applied: Record<string, unknown> = {}

  const claims = (value: Row | null) =>
    db.query("select set_config('request.jwt.claims', $1, false)", [
      value ? JSON.stringify(value) : '',
    ])
  const asUser = async (id: string, extra: Row = {}) => {
    await db.exec('reset role; set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
    await claims({ sub: id, session_id: sessions.get(id), ...extra })
  }
  const asRole = async (role: 'anon' | 'service_role') => {
    await db.exec(`reset role; set role ${role}`)
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await claims(null)
  }
  const asSystem = async () => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', '', false)")
    await claims(null)
  }
  const scalar = async <T = string>(sql: string, args: unknown[] = []) =>
    (await db.query<{ result: T }>(sql, args)).rows[0]!.result
  const system = async <T = Row>(sql: string, args: unknown[] = []) => {
    await asSystem()
    return (await db.query<T>(sql, args)).rows
  }
  const value = async <T = string>(sql: string, args: unknown[] = []) => {
    await asSystem()
    return scalar<T>(sql, args)
  }

  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
      created_at timestamptz, last_sign_in_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;
    create schema net;
    create table net.calls(id bigint generated always as identity, url text, headers jsonb, body jsonb);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
      headers jsonb default '{}', timeout_milliseconds integer default 5000) returns bigint language sql as
      $$ insert into net.calls(url, headers, body) values ($1, $4, $2) returning id $$;
    create schema vault;
    create table vault.secrets(id uuid primary key default gen_random_uuid(), name text unique, description text, secret text);
    create view vault.decrypted_secrets as select id, name, description, secret decrypted_secret from vault.secrets;
    create function vault.create_secret(new_secret text, new_name text default null, new_description text default '',
      new_key_id uuid default null) returns uuid language sql as
      $$ insert into vault.secrets(name, description, secret) values ($2, $3, $1) returning id $$;`)
  const migrations = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  // PRE is copied before the notices exist, as in the hosted project.
  for (const file of migrations.filter((f) => f < files.notices)) await db.exec(sqlOf(file))
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of migrations.filter((f) => f >= files.notices)) await db.exec(sqlOf(file))
  await db.exec(relaxQuotasSql)
  for (const s of schemas)
    applied[s] = await value(
      `select case when open_from = 'infinity' then 'closed' else 'open' end result from ${priv(s)}.push_settings`,
    )

  const token = (s: Schema) => value(`select wake_token result from ${priv(s)}.push_settings`)
  const service = async <T>(s: Schema, call: string, args: unknown[]) => {
    await asRole('service_role')
    return scalar<T>(`select ${s}.${call} result`, args)
  }
  const claim = async (s: Schema, max = 20) => {
    const wake = await token(s)
    return service<Claimed[]>(s, 'push_claim($1,$2)', [wake, max])
  }
  const settle = async (s: Schema, results: (Settlement | Row)[]) => {
    const wake = await token(s)
    await service(s, 'push_settle($1,$2)', [wake, JSON.stringify(results)])
  }
  const store = async (s: Schema, pair: unknown) => {
    const wake = await token(s)
    return service<VapidKeys | null>(s, 'push_store_sender_keys($1,$2)', [
      wake,
      JSON.stringify(pair),
    ])
  }
  /** Gives each environment its pair and opens production, as at release. */
  const open = async () => {
    for (const s of schemas) await store(s, keys[s])
    await system(`update private.push_settings set open_from = now()`)
    await system(`update private.news_settings set visible_from = now()`)
  }

  async function user(label: string) {
    const id = randomUUID()
    emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
    sessions.set(id, randomUUID())
    await system(
      'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
      [id, emails.get(id)],
    )
    await system('insert into auth.sessions(id, user_id) values ($1, $2)', [sessions.get(id), id])
    return id
  }
  type Subscription = { endpoint: string; p256dh: string; auth: string; vapid_public: string }
  const subscription = (s: Schema, over: Partial<Subscription> = {}): Subscription => ({
    endpoint: endpoint(),
    p256dh: p256dh(),
    auth: authKey(),
    vapid_public: keys[s].publicKey,
    ...over,
  })
  const register = (
    s: Schema,
    sub: unknown,
    switches: unknown = {},
    zone = 'Europe/Madrid',
    language = 'es',
  ) =>
    scalar<Device>(`select ${s}.register_push_device($1,$2,$3,$4) result`, [
      JSON.stringify(sub),
      language,
      zone,
      JSON.stringify(switches),
    ])
  /** A device of a person with some switches on. */
  const phone = async (s: Schema, who: string, switches: Partial<Record<Kind, boolean>> = all) => {
    await asUser(who)
    return (await register(s, subscription(s), switches)).id
  }

  /** Every notice of a campaign, oldest first; `wait` is how many seconds after its event it may leave. */
  const notices = async (s: Schema, c: string) =>
    system<Notice>(
      `select o.kind, o.state, o.reason, d.user_id, o.event_key, o.facts,
          round(extract(epoch from o.not_before - o.created_at))::float8 wait, o.expires_at::text expires
         from ${priv(s)}.push_outbox o join ${priv(s)}.push_devices d on d.id = o.device_id
        where o.campaign_id = $1 order by o.created_at, o.kind, d.user_id`,
      [c],
    )
  /** As if the waits of a campaign had passed. */
  const ripen = (s: Schema, c: string) =>
    system(
      `update ${priv(s)}.push_outbox set not_before = now() where campaign_id = $1 and state = 'pending'`,
      [c],
    )
  /** What would be sent now for a campaign, and is then marked as sent. */
  const sent = async (s: Schema, c: string) => {
    await ripen(s, c)
    const rows = (await claim(s, 50)).filter((r) => r.campaign.id === c)
    await settle(
      s,
      rows.map((r) => ({ id: r.id, outcome: 'sent' })),
    )
    return rows
  }
  const calls = async () => value<number>('select count(*)::int result from net.calls')

  async function join(s: Schema, c: string, dm: string, who: string) {
    await asUser(dm)
    const invitation = await scalar(`select ${s}.invite_campaign_member($1,$2) result`, [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query(`select ${s}.respond_campaign_invitation($1,true)`, [invitation])
  }
  const role = async (s: Schema, c: string, by: string, who: string, next: string | null) => {
    await asUser(by)
    await db.query(`select ${s}.change_campaign_member($1,$2,$3)`, [c, who, next])
  }
  const own = async (s: Schema, c: string, who: string, name: string) => {
    await asUser(who)
    const made = await scalar<unknown>(`select ${s}.create_own_character($1,$2,$3) result`, [
      c,
      name,
      randomUUID(),
    ])
    return typeof made === 'string' ? made : (made as { id: string }).id
  }
  const modules = async (s: Schema, c: string, dm: string, list: string[]) => {
    await asUser(dm)
    await db.query(`select ${s}.set_campaign_modules($1,$2)`, [c, list])
  }
  /** Koka's table with Bruna, Sael and Ilse (each with a character) and an outsider; nobody has a device. */
  async function table(s: Schema) {
    const dm = await user('koka')
    const bruna = await user('bruna')
    const sael = await user('sael')
    const ilse = await user('ilse')
    const outsider = await user('outsider')
    await asUser(dm)
    const c = await scalar(`select ${s}.create_campaign('La Puerta de Sal') result`)
    await modules(s, c, dm, ['party', 'inventory', 'combat', 'tabletop'])
    const characters: Record<string, string> = {}
    for (const [who, name] of [
      [bruna, 'Bruna'],
      [sael, 'Sael'],
      [ilse, 'Ilse'],
    ] as const) {
      await join(s, c, dm, who)
      characters[name] = await own(s, c, who, name)
    }
    return { c, dm, bruna, sael, ilse, outsider, characters }
  }
  const gold = async (
    s: Schema,
    c: string,
    dm: string,
    lines: [string, number][],
    key: string = randomUUID(),
  ) => {
    await asUser(dm)
    await db.query(`select ${s}.award_gold($1,$2,$3)`, [
      c,
      JSON.stringify({
        split: 'each',
        lines: lines.map(([character_id, amount]) => ({ character_id, amount })),
        reason: 'Recompensa',
      }),
      key,
    ])
    return key
  }

  return {
    db,
    keys,
    emails,
    sessions,
    applied,
    asUser,
    asRole,
    asSystem,
    scalar,
    system,
    value,
    token,
    service,
    claim,
    settle,
    store,
    open,
    user,
    subscription,
    register,
    phone,
    notices,
    ripen,
    sent,
    calls,
    join,
    role,
    own,
    modules,
    table,
    gold,
  }
}
export type Notices = Awaited<ReturnType<typeof openNotices>>
