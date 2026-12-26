import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
import { relaxQuotasSql } from './quota-fixture.ts'

// RYT-254: player news in account deletion, the account export, retention and the PRE refresh.
const migration = '20270216120000_player_news.sql'
const db = new PGlite()
type Json = Record<string, unknown>

const priv = (s: string) => (s === 'public' ? 'private' : 'pre_private')
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const json = (value: unknown) => JSON.stringify(value)
const count = async (sql: string, args: unknown[] = []) => {
  await asSystem()
  return scalar<number>(`select count(*)::int result from ${sql}`, args)
}

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query(
    'insert into auth.users(id, email, email_confirmed_at, created_at) values ($1, $2, now(), now())',
    [id, emails.get(id)],
  )
  return id
}
/** A campaign of the schema with a DM, two seated Players and an item. */
async function table(s: string) {
  const dm = await user('dm')
  const pa = await user('pa')
  const pb = await user('pb')
  await asUser(dm)
  const c = await scalar<string>(`select ${s}.create_campaign('Account town') result`)
  await db.query(`select ${s}.set_campaign_modules($1, $2)`, [c, ['party', 'inventory']])
  const chars: string[] = []
  for (const [name, who] of [
    ['Arin', pa],
    ['Bea', pb],
  ] as const) {
    await asUser(dm)
    const ch = await scalar<string>(`select ${s}.create_character($1, $2) result`, [c, name])
    const invitation = await scalar<string>(
      `select ${s}.invite_character_player($1, $2, $3) result`,
      [c, ch, emails.get(who)],
    )
    await asUser(who)
    await db.query(`select ${s}.respond_campaign_invitation($1, true)`, [invitation])
    chars.push(ch)
  }
  await asUser(dm)
  const potion = (
    await scalar<{ id: string }>(`select ${s}.save_item_definition($1,null,null,$2,$3) result`, [
      c,
      json({ name: 'Potion', category: 'consumable', value_gp: 1, weight_tenths: 1 }),
      randomUUID(),
    ])
  ).id
  const give = async (ch: string, actor = dm) => {
    await asUser(actor)
    await db.query(`select ${s}.grant_item($1,$2,$3,1,$4)`, [c, ch, potion, randomUUID()])
  }
  return { dm, pa, pb, c, arin: chars[0]!, bea: chars[1]!, potion, give }
}
async function deleteAccount(s: string, who: string) {
  await asUser(who)
  const key = randomUUID()
  await db.query(`select ${s}.prepare_account_deletion($1)`, [key])
  return scalar<Json>(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}',
      created_at timestamptz, last_sign_in_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;`)
  const files = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(relaxQuotasSql)
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  // Production's release gate opens before any data, as at release (PRE opened on apply).
  await db.exec('update private.news_settings set visible_from = now()')
}, 300000)
afterAll(() => db.close())

describe('account data of player news', () => {
  // PRE first: deleting the account in production removes the shared Auth user.
  it.each(['pre', 'public'])(
    '%s: exports the own rows and deletes them; the actor is cleared elsewhere',
    async (s) => {
      const t = await table(s)
      await t.give(t.arin)
      // Arin's Player invites Bea to trade, so a row of Bea names Arin's Player as its actor.
      await asUser(t.pa)
      await db.query(`select ${s}.invite_trade($1,$2,$3,$4)`, [t.c, t.arin, t.bea, randomUUID()])
      await asUser(t.pa)
      await db.query(`select ${s}.mark_news_module_seen($1, 'inventory')`, [t.c])

      await asUser(t.pa)
      const exported = (await scalar<{ news: Json[] }>(`select ${s}.export_my_data() result`)).news
      expect(exported).toEqual([
        {
          id: expect.any(String),
          campaign_id: t.c,
          character_id: t.arin,
          kind: 'item_received',
          module: 'inventory',
          payload: expect.objectContaining({ items: expect.any(Array) }),
          created_at: expect.any(String),
          updated_at: expect.any(String),
          seen_at: null,
          card_shown_at: null,
          undone_at: null,
        },
      ])
      expect(JSON.stringify(exported)).not.toContain(t.dm)
      await asUser(t.pb)
      expect(
        (await scalar<{ news: Json[] }>(`select ${s}.export_my_data() result`)).news.map(
          (n) => n.kind,
        ),
      ).toEqual(['trade_invited'])

      const deleted = await deleteAccount(s, t.pa)
      expect(deleted.auth_user).toBe(s === 'pre' ? 'shared' : 'deleted')
      expect(await count(`${priv(s)}.player_news where user_id = $1`, [t.pa])).toBe(0)
      expect(await count(`${priv(s)}.player_news_reads where user_id = $1`, [t.pa])).toBe(0)
      expect(await count(`${s}.news_signals where user_id = $1`, [t.pa])).toBe(0)
      // Bea's invitation stays, without who sent it.
      await asSystem()
      expect(
        (
          await db.query(`select kind, actor_id from ${priv(s)}.player_news where user_id = $1`, [
            t.pb,
          ])
        ).rows,
      ).toEqual([{ kind: 'trade_invited', actor_id: null }])

      await asSystem()
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      for (const kept of [
        `delete from ${priv(s)}.campaign_join_requests where user_id = viewer;`,
        `delete from ${priv(s)}.player_news where user_id = viewer;`,
        `delete from ${s}.profiles where user_id = viewer;`,
      ])
        expect(body).toContain(kept)
      const exportBody = await scalar<string>(
        `select pg_get_functiondef('${s}.export_my_data()'::regprocedure) result`,
      )
      for (const section of ["'join_requests'", "'starting_kits'", "'news'"])
        expect(exportBody).toContain(section)
    },
  )

  it.each(['public', 'pre'])(
    '%s: retention prunes old rows, trims to 300 and old signals',
    async (s) => {
      const t = await table(s)
      await t.give(t.arin)
      await asSystem()
      await db.query(
        `insert into ${priv(s)}.player_news (campaign_id, user_id, character_id, kind, module, subject_id,
          payload, created_at, updated_at)
        select $1, $2, $3, 'level_available', 'party', null, jsonb_build_object('level', 2),
          now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
          from generate_series(1, 305) g`,
        [t.c, t.pa, t.arin],
      )
      await db.query(
        `update ${priv(s)}.player_news set created_at = now() - interval '32 days'
        where id = (select id from ${priv(s)}.player_news where user_id = $1 order by created_at limit 1)`,
        [t.pa],
      )
      await db.query(
        `insert into ${s}.news_signals (user_id, campaign_id, created_at) values ($1, $2, now() - interval '2 days')`,
        [t.pa, t.c],
      )
      const result = await scalar<Json>(`select ${priv(s)}.prune_stale_rows() result`)
      expect(result).toMatchObject({
        player_news_expired: 1,
        player_news_trimmed: 5,
        news_signals: 1,
      })
      expect(await count(`${priv(s)}.player_news where user_id = $1`, [t.pa])).toBe(300)
      // The newest row (the grant) survives the trim.
      expect(
        await count(`${priv(s)}.player_news where user_id = $1 and kind = 'item_received'`, [t.pa]),
      ).toBe(1)
      expect(await count(`${s}.news_signals where user_id = $1`, [t.pa])).toBe(1)
    },
  )

  it('patches each function once when the file runs again', async () => {
    await asSystem()
    await db.exec(
      readFileSync('supabase/migrations/20270218120000_player_news_account_data.sql', 'utf8'),
    )
    for (const s of ['public', 'pre']) {
      const body = await scalar<string>(
        `select pg_get_functiondef('${s}.delete_my_account(text,uuid)'::regprocedure) result`,
      )
      expect(body.split('.player_news where user_id = viewer').length).toBe(2)
      const exportBody = await scalar<string>(
        `select pg_get_functiondef('${s}.export_my_data()'::regprocedure) result`,
      )
      expect(exportBody.split("'news', coalesce(").length).toBe(2)
      const prune = await scalar<string>(
        `select pg_get_functiondef('${priv(s)}.prune_stale_rows()'::regprocedure) result`,
      )
      expect(prune.split('player_news_expired').length).toBe(2)
      if (s === 'pre')
        for (const fn of [body, exportBody, prune]) expect(fn).not.toMatch(/\bpublic\.|\bprivate\./)
    }
  })

  it('the migrations run again without duplicating anything', async () => {
    await asSystem()
    for (const file of [
      '20270216120000_player_news.sql',
      '20270217120000_player_news_observers.sql',
    ])
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
    for (const s of ['public', 'pre'])
      expect(
        await count(
          `pg_trigger g join pg_class r on r.oid = g.tgrelid join pg_namespace n on n.oid = r.relnamespace
            where n.nspname = $1 and g.tgname like 'news_from_%'`,
          [s],
        ),
      ).toBe(13)
  })

  it('PRE functions and triggers point at PRE only', async () => {
    await asSystem()
    const defs = await db.query<{ def: string }>(
      `select pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('pre', 'pre_private') and (p.proname like 'news%' or p.proname like '%_my_news'
          or p.proname like 'mark_news%')`,
    )
    expect(defs.rows.length).toBeGreaterThan(20)
    for (const { def } of defs.rows) expect(def).not.toMatch(/\bpublic\.|\bprivate\./)
    const triggers = await db.query<{ def: string }>(
      `select pg_get_triggerdef(g.oid) def from pg_trigger g join pg_class r on r.oid = g.tgrelid
         join pg_namespace n on n.oid = r.relnamespace
        where n.nspname in ('pre', 'pre_private') and g.tgname like 'news%'`,
    )
    expect(triggers.rows).toHaveLength(14)
    for (const { def } of triggers.rows) expect(def).not.toMatch(/\bpublic\.|\bprivate\./)
    // Every function this feature adds is SECURITY DEFINER or immutable, with an empty search_path.
    const loose = await db.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private', 'pre', 'pre_private')
          and (p.proname like 'news%' or p.proname in ('list_my_news', 'mark_news_seen',
            'mark_news_module_seen', 'mark_news_card_shown'))
          and not coalesce(p.proconfig @> array['search_path=""'], false)`,
    )
    expect(loose.rows).toEqual([])
  })

  it('the PRE refresh copies the rows and writes no news of its own', async () => {
    const t = await table('public')
    await t.give(t.arin)
    const before = await count('private.player_news')
    await asSystem()
    const productionGate = await scalar<string>(
      'select visible_from::text result from private.news_settings',
    )
    expect(
      await scalar<string>(
        "select (visible_from <> 'infinity')::text result from pre_private.news_settings",
      ),
    ).toBe('true')
    await db.exec('begin isolation level repeatable read')
    await db.query('select pre_admin.refresh(true,false)')
    await db.exec('commit')
    expect(await count('pre_private.player_news')).toBe(before)
    expect(await count('private.player_news')).toBe(before)
    expect(await count('pre_private.player_news where user_id = $1', [t.pa])).toBe(1)
    // Triggers are installed again after the copy.
    expect(
      await count(
        `pg_trigger g join pg_class r on r.oid = g.tgrelid join pg_namespace n on n.oid = r.relnamespace
          where n.nspname = 'pre' and g.tgname like 'news_from_%'`,
      ),
    ).toBe(13)
    // PRE keeps its own gate, opened by the refresh: production's value is not copied, the copied
    // rows written before it stay hidden, and what happens after it shows.
    await asSystem()
    expect(
      (
        await db.query<{ n: number; recent: boolean }>(
          `select count(*)::int n, bool_and(visible_from > now() - interval '1 minute'
             and visible_from < 'infinity') recent from pre_private.news_settings`,
        )
      ).rows,
    ).toEqual([{ n: 1, recent: true }])
    expect(
      await scalar<string>('select visible_from::text result from private.news_settings'),
    ).toBe(productionGate)
    await asUser(t.pa)
    expect(
      (await scalar<{ rows: Json[] }>('select pre.list_my_news($1) result', [t.c])).rows,
    ).toHaveLength(0)
    await asUser(t.dm)
    await db.query('select pre.grant_item($1,$2,$3,1,$4)', [t.c, t.arin, t.potion, randomUUID()])
    await asUser(t.pa)
    expect(
      (await scalar<{ rows: Json[] }>('select pre.list_my_news($1) result', [t.c])).rows,
    ).toHaveLength(1)
  })
})
