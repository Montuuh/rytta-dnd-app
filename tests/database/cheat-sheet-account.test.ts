import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CheatPin, CheatSheetRow } from '../../src/shared/api/cheat-functions.ts'
import {
  openNotices,
  priv,
  schemas,
  sqlOf,
  type Notices,
  type Row,
  type Schema,
} from './notices-fixture.ts'

// RYT-268: "Lo tuyo" in account deletion, the export, the daily retention and the PRE refresh.
const account = '20270304130000_cheat_sheet_account_data.sql'
let db: Notices
beforeAll(async () => {
  db = await openNotices()
}, 300_000)
afterAll(() => db.db.close())

const prone: CheatPin = { kind: 'rule', ref: 'condition.prone', name: 'Derribado' }
const read = async (s: Schema, c: string, who: string) => {
  await db.asUser(who)
  return db.scalar<CheatSheetRow>(`select ${s}.get_cheat_sheet($1) result`, [c])
}
/** Somebody's paper with some words and one pin. */
const write = async (s: Schema, c: string, who: string, note: string) => {
  const { note_revision } = await read(s, c, who)
  await db.scalar(`select ${s}.save_cheat_note($1,$2,$3) result`, [c, note, note_revision])
  await db.scalar(`select ${s}.set_cheat_pin($1,$2,$3,$4,true) result`, [
    c,
    prone.kind,
    prone.ref,
    prone.name,
  ])
}
const exported = async (s: Schema, who: string) => {
  await db.asUser(who)
  return db.scalar<{ cheat_sheets: Row[]; truncated: string[] }>(
    `select ${s}.export_my_data() result`,
  )
}
const remove = async (s: Schema, who: string) => {
  await db.asUser(who)
  const key = randomUUID()
  await db.db.query(`select ${s}.prepare_account_deletion($1)`, [key])
  await db.scalar(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
}
const prune = async (s: Schema) => {
  await db.asSystem()
  return (await db.scalar<{ cheat_sheets: number }>(`select ${priv(s)}.prune_stale_rows() result`))
    .cheat_sheets
}
const count = (s: Schema, where: string, args: unknown[]) =>
  db.value<number>(`select count(*)::int result from ${priv(s)}.cheat_sheets where ${where}`, args)
/** As if that many days had passed for a sheet. */
const age = (s: Schema, c: string, who: string, days: number) =>
  db.system(
    `update ${priv(s)}.cheat_sheets set updated_at = updated_at - make_interval(days => $3),
        unused_since = unused_since - make_interval(days => $3) where campaign_id = $1 and user_id = $2`,
    [c, who, days],
  )

// PRE first: deleting an account in production removes the Auth user they share.
describe.each(['pre', 'public'] as const)('%s: account data', (s) => {
  it('exports my own paper and the names of my pins, and nobody else’s', async () => {
    const t = await db.table(s)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    await write(s, t.c, t.dm, 'De Olga')
    await write(s, t.c, t.sael, 'De Sael')
    const mine = (name: string | null, note: string) => [
      {
        campaign_id: t.c,
        campaign_name: name,
        note,
        pins: [{ kind: 'rule', name: 'Derribado' }],
        updated_at: expect.any(String) as unknown,
      },
    ]
    expect((await exported(s, t.dm)).cheat_sheets).toEqual(mine('La Puerta de Sal', 'De Olga'))
    expect((await exported(s, t.bruna)).cheat_sheets).toEqual([])
    // Their own words stay theirs once they are out; the campaign's name does not.
    await db.role(s, t.c, t.dm, t.sael, null)
    expect((await exported(s, t.sael)).cheat_sheets).toEqual(mine(null, 'De Sael'))
  })

  it('an AI app would not find it in the export either', async () => {
    const t = await db.table(s)
    await write(s, t.c, t.dm, 'De Olga')
    await db.asUser(t.dm, { client_id: randomUUID() })
    const out = await db.scalar<{ cheat_sheets: Row[] }>(`select ${s}.export_my_data() result`)
    expect(out.cheat_sheets).toEqual([])
  })

  it('caps the section and says so', async () => {
    const t = await db.table(s)
    await db.system(
      `with made as (insert into ${s}.campaigns(id, name, owner_id)
          select gen_random_uuid(), 'La Puerta de Sal ' || n, $1 from generate_series(1, 501) n returning id)
        insert into ${priv(s)}.cheat_sheets(campaign_id, user_id) select id, $1 from made`,
      [t.dm],
    )
    const all = await exported(s, t.dm)
    expect(all.cheat_sheets).toHaveLength(500)
    expect(all.truncated).toContain('cheat_sheets')
  })

  it('a DM who goes takes their sheet and leaves the other DM’s', async () => {
    const t = await db.table(s)
    const mine = await db.table(s)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    await write(s, t.c, t.dm, 'De Olga')
    await write(s, t.c, t.sael, 'De Sael')
    // Also where they are no longer a DM.
    await db.join(s, mine.c, mine.dm, t.dm)
    await db.role(s, mine.c, mine.dm, t.dm, 'dm')
    await write(s, mine.c, t.dm, 'De otra mesa')
    await db.role(s, mine.c, mine.dm, t.dm, null)
    await remove(s, t.dm)
    expect(await count(s, 'user_id = $1', [t.dm])).toBe(0)
    expect(await read(s, t.c, t.sael)).toMatchObject({ note: 'De Sael' })
  })

  it('a campaign that goes takes its sheets', async () => {
    const dm = await db.user('olga')
    await db.asUser(dm)
    const c = await db.scalar(`select ${s}.create_campaign('Sin nadie') result`)
    await write(s, c, dm, 'Sola')
    await db.system(`delete from ${s}.campaigns where id = $1`, [c])
    expect(await count(s, 'campaign_id = $1', [c])).toBe(0)
  })

  it('lasts thirty days after its person stops being a DM, however old it was', async () => {
    const t = await db.table(s)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    await db.role(s, t.c, t.dm, t.ilse, 'dm')
    await db.role(s, t.c, t.dm, t.bruna, 'dm')
    for (const who of [t.dm, t.sael, t.ilse, t.bruna]) {
      await write(s, t.c, who, 'Se queda')
      await age(s, t.c, who, 400)
    }
    expect(await prune(s)).toBe(0)
    await db.role(s, t.c, t.dm, t.sael, 'player')
    await db.role(s, t.c, t.dm, t.ilse, null)
    await db.role(s, t.c, t.dm, t.bruna, 'player')
    // Not the same night, though nobody had touched it for a year.
    expect(await prune(s)).toBe(0)
    for (const who of [t.sael, t.ilse, t.bruna]) await age(s, t.c, who, 29)
    expect(await prune(s)).toBe(0)
    // Whoever is a DM again starts over, also if the run has not seen it yet.
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    for (const who of [t.sael, t.ilse, t.bruna]) await age(s, t.c, who, 2)
    // One is out of the campaign and the other stayed as a Player.
    expect(await prune(s)).toBe(2)
    expect(await read(s, t.c, t.sael)).toMatchObject({ note: 'Se queda', pins: [prone] })
    expect(await count(s, 'campaign_id = $1 and unused_since is null', [t.c])).toBe(2)
    expect(await count(s, 'campaign_id = $1', [t.c])).toBe(2)
  })
})

describe('the patches', () => {
  const bodies = () =>
    db.value(
      `select string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text) result from pg_proc p
        where p.proname in ('delete_my_account','export_my_data','prune_stale_rows')`,
    )

  it('are there once, beside those of before, and running the file again changes nothing', async () => {
    const before = await bodies()
    await db.asSystem()
    await db.db.exec(sqlOf(account))
    expect(await bodies()).toBe(before)
    for (const s of schemas)
      for (const part of [
        `delete from ${priv(s)}.cheat_sheets where user_id = viewer`,
        `from ${priv(s)}.cheat_sheets s join ${s}.campaigns c`,
        `delete from ${priv(s)}.cheat_sheets cs`,
        `update ${priv(s)}.table_shows set shown_by = null`,
        `from ${priv(s)}.stash_moves m\n`,
        `delete from ${priv(s)}.table_shows ts`,
      ])
        expect(before.split(part), part).toHaveLength(2)
  })

  it.each([
    [
      'an anchor that is gone',
      `replace(def, 'delete from pre.profiles where user_id = viewer;', '')`,
      /pre\.delete_my_account\(text,uuid\) changed: one anchor expected/,
    ],
    [
      'an anchor that is there twice',
      `replace(def, 'delete from pre.profiles where user_id = viewer;',
        'delete from pre.profiles where user_id = viewer; delete from pre.profiles where user_id = viewer;')`,
      /pre\.delete_my_account\(text,uuid\) changed: one anchor expected/,
    ],
    [
      'a body from before the shows',
      `replace(def, '.table_shows set shown_by = null', '.table_shows set label = ''''')`,
      /apply 20270303150000_table_shows_account_data\.sql first/,
    ],
  ])('stop on %s, and change nothing', async (_, change, message) => {
    const before = await bodies()
    await db.asSystem()
    await db.db.exec('begin')
    try {
      await db.db
        .exec(`do $x$ declare def text := pg_get_functiondef('pre.delete_my_account(text,uuid)'::regprocedure);
        begin
          def := replace(def, 'delete from pre_private.cheat_sheets where user_id = viewer; ', '');
          execute ${change};
        end; $x$`)
      await expect(db.db.exec(sqlOf(account))).rejects.toThrow(message)
    } finally {
      await db.db.exec('rollback')
    }
    expect(await bodies()).toBe(before)
  })
})

// Last: it replaces PRE.
it('a PRE refresh copies no row, and PRE works on its own', async () => {
  const t = await db.table('public')
  await write('public', t.c, t.dm, 'Produccion')
  await db.asSystem()
  await db.db.exec('begin isolation level repeatable read')
  const report = (
    await db.scalar<{ tables: { source: string; schemaOnly: boolean }[] }>(
      'select pre_admin.refresh(true,false) result',
    )
  ).tables
  await db.db.exec('commit')
  expect(report.find((r) => r.source === 'private.cheat_sheets')).toMatchObject({
    schemaOnly: true,
  })
  expect(await count('pre', 'true', [])).toBe(0)
  expect(await read('pre', t.c, t.dm)).toEqual({ note: '', note_revision: 0, pins: [] })
  await write('pre', t.c, t.dm, 'Prueba')
  expect(await read('public', t.c, t.dm)).toMatchObject({ note: 'Produccion' })
  await db.asRole('service_role')
  await expect(db.db.query('select * from pre_private.cheat_sheets')).rejects.toThrow(
    /permission denied/,
  )
})
