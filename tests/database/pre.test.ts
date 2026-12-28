import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'
const db = new PGlite()
const dm = randomUUID(),
  player = randomUUID(),
  outsider = randomUUID()
let campaign: string, character: string, backupId: string
const asUser = async (id: string) => {
  await db.exec('reset role;set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
}
const scalar = async (sql: string, args: unknown[] = []) =>
  (await db.query<{ id: string }>(sql, args)).rows[0]!.id
beforeAll(async () => {
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`)
  for (const [id, email] of [
    [dm, 'dm@example.com'],
    [player, 'player@example.com'],
    [outsider, 'other@example.com'],
  ])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [
      id,
      email,
    ])
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await asUser(dm)
  campaign = await scalar("select public.create_campaign('Source campaign') id")
  character = await scalar("select public.create_character($1,'Arin') id", [campaign])
  await db.exec('reset role')
  await db.query(
    "insert into public.campaign_members(campaign_id,user_id,role) values($1,$2,'player')",
    [campaign, player],
  )
  await asUser(dm)
  await db.query('select public.assign_character($1,$2,$3)', [campaign, character, player])
  await db.exec('reset role')
}, 30000)
afterAll(() => db.close())
describe('public to pre bulk refresh', () => {
  it('requires a stable transaction and dry-run writes nothing', async () => {
    await expect(db.query('select pre_admin.refresh()')).rejects.toThrow(/REPEATABLE READ/)
    await db.exec('begin isolation level repeatable read read only')
    const report = await db.query<{ result: { dryRun: boolean; tables: unknown[] } }>(
      'select pre_admin.refresh() result',
    )
    expect(report.rows[0]!.result.dryRun).toBe(true)
    // RYT-034 added trades and trade_offer_items; RYT-007 added five combat tables and
    // private.combat_requests; RYT-008 added glossary_entries; RYT-044 added
    // private.character_requests; RYT-055 added five tabletop tables and private.tabletop_requests;
    // RYT-078 added profiles; RYT-080 added rest_requests and private.rest_votes; RYT-089 added
    // campaign_srd_bestiary and campaign_srd_removed; RYT-092 added content_packs, content_entries,
    // private.content_editors and private.content_requests; RYT-105 added item_proposals; RYT-113
    // added encounter_signals and private.quota_limits; RYT-115 added
    // private.account_deletion_requests; RYT-130/133 added campaign_events, campaign_rolls,
    // campaign_roll_signals and private.campaign_requests; RYT-144 added private.loot_batches.
    // RYT-145 adds private encounter plans, handoffs and separately published session recaps.
    // RYT-153 adds private.super_admins, admin_campaign_access, admin_favourites and admin_audit.
    // RYT-006 adds quests, quest_objectives, quest_signals, private.quest_notes and quest_reads.
    // RYT-162 adds content_entry_versions, campaign_content and campaign_content_hidden.
    // RYT-190 adds ai_requests and private.ai_budget, ai_prices, ai_access and ai_results.
    // RYT-196 adds private.ai_refusals.
    // RYT-208 adds economy_charters and economy_acknowledgements.
    // RYT-211 adds gold_movements and reward_promises.
    // RYT-212 adds market_events and market_listing_state.
    // RYT-213 adds chronicle_episodes, chronicle_people, chronicle_facts, chronicle_signals and
    // private.chronicle_notes and chronicle_revisions.
    // RYT-009 adds chronicle_albums and chronicle_pictures.
    // RYT-214 adds the six map tables and private.chronicle_map_state.
    // RYT-216 adds chronicle_chapters and chronicle_book_parts, and private.chronicle_book_state,
    // chronicle_chapter_versions and chronicle_chapter_authors.
    // RYT-217 adds chronicle_book_notes and private.chronicle_dm_notes, then
    // private.chronicle_note_tombstones.
    // RYT-218 adds chronicle_sessions and chronicle_session_notes.
    // The chronicle audit adds private.chronicle_chapter_tombstones.
    // Map arrangements add private.chronicle_arrangements.
    // RYT-233 adds five private tables of the MCP server; RYT-234 its pending changes and their
    // signal; RYT-235 the table of pending kinds.
    // RYT-246 adds campaign_starts and private.campaign_create_requests.
    // RYT-245 adds join_request_signals and private.campaign_join_codes, campaign_join_requests
    // and join_code_attempts.
    // RYT-247 adds starting_kits.
    // RYT-254 adds news_signals and private.player_news, player_news_reads and news_settings.
    // RYT-258 adds private.chronicle_places.
    // RYT-263 adds private.next_sessions and next_session_answers.
    // RYT-264 adds private.push_settings, push_devices and push_outbox.
    // RYT-265 adds stash_signals and private.stashes, stash_lots and stash_moves.
    // RYT-266 adds show_signals and private.table_shows and table_show_people.
    // RYT-276 adds private.failure_settings, failures and failure_reports.
    expect(report.rows[0]!.result.tables).toHaveLength(148)
    expect((await db.query("select to_regnamespace('pre') ns")).rows).toEqual([{ ns: null }])
    await db.exec('commit')
  })
  it('clones data, foreign keys, audit triggers, grants and RLS; writes stay in PRE', async () => {
    // RYT-265: a stash with gold, to be copied like the satchels.
    await asUser(dm)
    await db.query('select public.change_stash_gold($1, null, 12, $2)', [campaign, randomUUID()])
    await db.exec('reset role')
    await db.exec(
      withExposureSql(
        etlCommand(['--apply']).query,
        readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
      ),
    )
    expect((await db.query('select * from pre.characters')).rows).toEqual(
      (await db.query('select * from public.characters')).rows,
    )
    // RYT-190: PRE holds its AI caps to 10 USD and ignores access copied from production.
    expect(
      (
        await db.query<Record<string, unknown>>(
          `select pre_private.ai_environment() env, pre_private.ai_cap(90)::float8 pre_cap,
            private.ai_cap(90)::float8 prod_cap,
            pg_get_expr(d.adbin, d.adrelid) granted_in_default
           from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where d.adrelid = 'pre_private.ai_access'::regclass and a.attname = 'granted_in'`,
        )
      ).rows,
    ).toEqual([{ env: 'pre.', pre_cap: 10, prod_cap: 90, granted_in_default: "'pre.'::text" }])
    expect((await db.query('select * from pre.character_events order by id')).rows).toEqual(
      (await db.query('select * from public.character_events order by id')).rows,
    )
    const baseline = await db.query('select * from public.character_resources')
    await asUser(dm)
    await db.query('select pre.set_character_resources($1,$2,0,99,3,4,1,$3)', [
      campaign,
      character,
      randomUUID(),
    ])
    expect((await db.query('select gold::float8 gold from pre.character_resources')).rows).toEqual([
      { gold: 99 },
    ])
    expect((await db.query('select * from public.character_resources')).rows).toEqual(baseline.rows)
    // RYT-211: the PRE edit is journaled in PRE only, and the deferred guard is cloned as such.
    await db.exec('reset role')
    expect(
      (await db.query('select delta::float8 delta, kind from pre.gold_movements')).rows,
    ).toEqual([{ delta: 99, kind: 'manual' }])
    expect((await db.query('select * from public.gold_movements')).rows).toEqual([])
    expect(
      (
        await db.query(
          `select n.nspname schema, t.tgdeferrable deferrable, t.tginitdeferred deferred,
              p.oid::regprocedure::text fn
             from pg_trigger t join pg_class c on c.oid = t.tgrelid
             join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid
            where t.tgname = 'gold_journal_guard' order by 1`,
        )
      ).rows,
    ).toEqual([
      { schema: 'pre', deferrable: true, deferred: true, fn: 'pre_private.gold_journal_guard()' },
      { schema: 'public', deferrable: true, deferred: true, fn: 'private.gold_journal_guard()' },
    ])
    // RYT-265: PRE works on its own copy of the stash, with its guard.
    await asUser(dm)
    await db.query('select pre.change_stash_gold($1, null, -5, $2)', [campaign, randomUUID()])
    expect(
      (
        await db.query(
          "select pre.get_stash($1) ->> 'gold' pre, public.get_stash($1) ->> 'gold' public",
          [campaign],
        )
      ).rows,
    ).toEqual([{ pre: '7.00', public: '12.00' }])
    await db.exec('reset role')
    await expect(
      db.query('update pre_private.stashes set gold = 1, revision = revision + 1'),
    ).rejects.toThrow('Stash gold change without move')
    await asUser(dm)
    expect((await db.query('select * from pre.character_events')).rows).toHaveLength(4)
    expect((await db.query('select * from public.character_events')).rows).toHaveLength(3)
    await expect(db.query('update pre.character_resources set gold=123')).rejects.toThrow(
      /permission denied/,
    )
    await asUser(player)
    expect((await db.query('select * from pre.characters')).rows).toHaveLength(1)
    await expect(db.query("select pre.create_character($1,'Bad')", [campaign])).rejects.toThrow(
      /Forbidden/,
    )
    await expect(db.query('select pre_admin.refresh()')).rejects.toThrow(/permission denied/)
    await expect(db.query('select * from pre.character_events')).resolves.toHaveProperty('rows', [])
    await asUser(outsider)
    expect((await db.query('select * from pre.characters')).rows).toHaveLength(0)
    await db.exec('reset role;set role anon')
    await expect(db.query('select * from pre.characters')).rejects.toThrow(/permission denied/)
    await expect(db.query('select pre_admin.snapshot()')).rejects.toThrow(/permission denied/)
    await db.exec('reset role;set role service_role')
    await expect(db.query('select pre_admin.refresh()')).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
  })
  it('refuses unsupported source views before creating a partial copy', async () => {
    await db.exec('create view public.unsupported_view as select id from public.characters')
    await db.exec('begin isolation level repeatable read')
    await expect(db.query('select pre_admin.refresh(true,false)')).rejects.toThrow(/Unsupported/)
    await db.exec('rollback')
    expect((await db.query('select gold::float8 gold from pre.character_resources')).rows).toEqual([
      { gold: 99 },
    ])
    await db.exec('drop view public.unsupported_view')
  })
  it('requires explicit replacement, captures previous PRE and safely refreshes', async () => {
    await db.exec('begin isolation level repeatable read')
    await expect(db.query('select pre_admin.refresh(false,false)')).rejects.toThrow(/PRE exists/)
    await db.exec('rollback')
    const snapshot = (
      await db.query<{ data: Record<string, unknown> }>('select pre_admin.snapshot() data')
    ).rows[0]!.data
    expect(snapshot['pre.character_resources']).toEqual(
      expect.arrayContaining([expect.objectContaining({ gold: 99 })]),
    )
    await db.exec('begin isolation level repeatable read')
    const result = await db.query<{ result: { backupId: string } }>(
      'select pre_admin.refresh(true,false) result',
    )
    backupId = result.rows[0]!.result.backupId
    await db.exec('commit')
    expect((await db.query('select * from pre.character_resources')).rows).toEqual(
      (await db.query('select * from public.character_resources')).rows,
    )
  })
  it('refuses external dependencies and rolls back replacement without affecting PROD', async () => {
    await db.exec(
      'create schema outside;create view outside.reference as select * from pre.characters',
    )
    await db.exec('begin isolation level repeatable read')
    await expect(db.query('select pre_admin.refresh(true,false)')).rejects.toThrow(/depend/)
    await db.exec('rollback')
    expect((await db.query('select * from outside.reference')).rows).toHaveLength(1)
    expect((await db.query('select * from public.characters')).rows).toHaveLength(1)
    await expect(db.query('select pre_admin.restore($1)', [backupId])).rejects.toThrow(
      /dependencies/,
    )
    await db.exec('drop view outside.reference')
  })
  it('restores a registered full PRE backup and preserves the current one', async () => {
    const restored = await db.query<{ result: { backupId: string } }>(
      'select pre_admin.restore($1) result',
      [backupId],
    )
    expect(restored.rows[0]!.result.backupId).toBeTruthy()
    expect((await db.query('select gold::float8 gold from pre.character_resources')).rows).toEqual([
      { gold: 99 },
    ])
    expect(
      (await db.query('select gold::float8 gold from public.character_resources')).rows,
    ).toEqual([{ gold: 0 }])
    await expect(db.query('select pre_admin.restore($1)', [backupId])).rejects.toThrow(
      /unavailable/,
    )
    await asUser(dm)
    await db.query("select pre.create_character($1,'After restore')", [campaign])
    expect((await db.query('select * from public.characters')).rows).toHaveLength(1)
    await db.exec('reset role')
  })
  it('does not use PROD membership to authorize PRE operations', async () => {
    await asUser(dm)
    const prodOnly = await scalar("select public.create_campaign('Only PROD') id")
    await expect(db.query("select pre.create_character($1,'Bad')", [prodOnly])).rejects.toThrow(
      /Forbidden/,
    )
    await asUser(outsider)
    await db.query("select pre.create_campaign('Other campaign')")
    await expect(
      db.query("select pre.create_character($1,'Cross-campaign')", [campaign]),
    ).rejects.toThrow(/Forbidden/)
    await asUser(dm)
    await db.query('select pre.change_campaign_member($1,$2,null)', [campaign, player])
    await asUser(player)
    expect((await db.query('select * from pre.characters')).rows).toHaveLength(0)
    expect((await db.query('select * from public.characters')).rows).toHaveLength(1)
    await db.exec('reset role')
  })
  it('creates the join tables in PRE without their production rows', async () => {
    // RYT-245: a production table code must not work in PRE, and PRE keeps its own attempts.
    await asUser(dm)
    const code = (
      await db.query<{ code: string }>('select code from public.ensure_campaign_join_code($1)', [
        campaign,
      ])
    ).rows[0]!.code
    await asUser(outsider)
    await db.query('select public.preview_campaign_join($1)', [
      code.startsWith('2') ? '333333' : '222222',
    ])
    await db.query('select public.request_campaign_join($1)', [code])
    await db.exec('reset role')
    const joinTables = [
      ['private', 'campaign_join_codes'],
      ['private', 'campaign_join_requests'],
      ['private', 'join_code_attempts'],
      ['public', 'join_request_signals'],
    ]
    const count = async (table: string) =>
      Number((await db.query<{ n: number }>(`select count(*)::int n from ${table}`)).rows[0]!.n)
    for (const [schema, table] of joinTables)
      expect(await count(`${schema}.${table}`), table).toBeGreaterThan(0)
    await db.exec('begin isolation level repeatable read')
    const report = (
      await db.query<{
        result: { tables: { source: string; rows: number; schemaOnly: boolean }[] }
      }>('select pre_admin.refresh(true,false) result')
    ).rows[0]!.result
    await db.exec('commit')
    expect(
      report.tables
        .filter((t) => t.schemaOnly)
        .map((t) => t.source)
        .sort(),
    ).toEqual(
      // RYT-254: PRE keeps its own release gate of player news. RYT-263: nor where people play.
      // RYT-264: nor the phones of production, its queue or its gate.
      [
        ...joinTables.map(([schema, table]) => `${schema}.${table}`),
        'private.news_settings',
        'private.next_sessions',
        'private.next_session_answers',
        'private.campaign_requests',
        'private.push_devices',
        'private.push_outbox',
        'private.push_settings',
        // RYT-266: nor what a DM showed, nor to whom.
        'private.cheat_sheets',
        'private.table_shows',
        'private.table_show_people',
        'public.show_signals',
        // RYT-276: nor what failed on the devices of production, nor its gate of the mail.
        'private.failure_settings',
        'private.failures',
        'private.failure_reports',
      ].sort(),
    )
    for (const [schema, table] of joinTables)
      expect(await count(`${schema === 'public' ? 'pre' : 'pre_private'}.${table}`), table).toBe(0)
    // Every other table is still copied with its rows.
    expect(await count('pre.campaigns')).toBe(await count('public.campaigns'))
    await asUser(outsider)
    expect(
      (await db.query<{ r: { status: string } }>('select pre.preview_campaign_join($1) r', [code]))
        .rows[0]!.r.status,
    ).toBe('unknown')
    await expect(db.query('select * from pre_admin.etl_schema_only')).rejects.toThrow(
      /permission denied/,
    )
    await db.exec('reset role;set role service_role')
    await expect(db.query('select * from pre_admin.etl_schema_only')).rejects.toThrow(
      /permission denied/,
    )
    await db.exec('reset role')
  })
})
