import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  files,
  note,
  openShows,
  picture,
  priv,
  schemas,
  sqlOf,
  type Row,
  type Schema,
  type ShowsDb,
} from './table-shows-fixture.ts'

// RYT-266: what the DM shows in account deletion, the export, the daily retention and the PRE refresh.
let db: ShowsDb
beforeAll(async () => {
  db = await openShows()
}, 300_000)
afterAll(() => db.db.close())

type Shown = Row & { content: unknown; people?: number }
const exported = async (s: Schema, who: string) => {
  await db.asUser(who)
  const { shown_to_me, shown_by_me } = await db.scalar<{
    shown_to_me: Shown[]
    shown_by_me: Shown[]
  }>(`select ${s}.export_my_data() result`)
  return { to: shown_to_me, by: shown_by_me }
}
const remove = async (s: Schema, who: string) => {
  await db.asUser(who)
  const key = randomUUID()
  await db.db.query(`select ${s}.prepare_account_deletion($1)`, [key])
  await db.scalar(`select ${s}.delete_my_account('DELETE', $1) result`, [key])
}
const prune = async (s: Schema) => {
  await db.asSystem()
  return db.scalar<Row>(`select ${priv(s)}.prune_stale_rows() result`)
}
const count = (from: string, args: unknown[]) =>
  db.value<number>(`select count(*)::int result from ${from}`, args)

// PRE first: deleting an account in production removes the Auth user they share.
describe.each(['pre', 'public'] as const)('%s: account data', (s) => {
  it('exports what was shown to me, with the words of what I keep, and what I showed, without who', async () => {
    const t = await db.table(s)
    const file = await db.upload(s, t.c, t.dm)
    const kept = await db.show(s, t, note('Se queda'), [t.bruna, t.ilse])
    await db.asUser(t.bruna)
    await db.rpc.mark(s, kept)
    await db.show(s, t, picture(file, { label: 'Ahogado' }, { title: 'Un retrato' }), null, false)
    const mine = await exported(s, t.bruna)
    const own = {
      campaign_id: t.c,
      campaign_name: 'La Puerta de Sal',
      shown_at: expect.any(String) as unknown,
      closed_at: null,
    }
    expect(mine).toEqual({
      to: [
        {
          ...own,
          kind: 'note',
          content: { body: 'Se queda' },
          opened_at: expect.any(String) as unknown,
        },
        { ...own, kind: 'picture', content: null, opened_at: null },
      ],
      by: [],
    })
    const given = await exported(s, t.dm)
    expect(given.to).toEqual([])
    expect(given.by).toMatchObject([
      { kind: 'note', content: { body: 'Se queda' }, keep: true, for_all: false, people: 2 },
      { kind: 'picture', label: 'Ahogado', keep: false, for_all: true, people: 3 },
    ])
    for (const text of [JSON.stringify(mine), JSON.stringify(given)]) {
      for (const account of [t.dm, t.bruna, t.ilse, t.sael]) expect(text).not.toContain(account)
      expect(text).not.toContain('full.webp')
    }
    expect(JSON.stringify(given)).not.toContain('opened')
    expect(JSON.stringify(mine)).not.toContain('Ahogado')
    expect(await exported(s, t.outsider)).toEqual({ to: [], by: [] })
    // With the chronicle off, or out of the campaign, they cannot read it: nor here.
    await db.modules(s, t.c, t.dm, ['party'])
    expect((await exported(s, t.bruna)).to.map((x) => x.content)).toEqual([null, null])
    await db.modules(s, t.c, t.dm, db.everyModule)
    await db.role(s, t.c, t.dm, t.bruna, null)
    expect((await exported(s, t.bruna)).to[0]).toMatchObject({ campaign_name: null, content: null })
  })

  it('exports the switch of each device with the others', async () => {
    const who = await db.user('phones')
    await db.open()
    await db.asUser(who)
    await db.register(s, db.subscription(s), { show: true })
    const { notice_devices } = await db.scalar<{ notice_devices: Row[] }>(
      `select ${s}.export_my_data() result`,
    )
    expect(notice_devices).toMatchObject([{ show: true, turn: false, join: false }])
  })

  it('a Player who goes takes what they were shown; a DM leaves what they showed', async () => {
    const t = await db.table(s)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    const id = await db.show(s, t, note('Se queda'), [t.bruna, t.ilse])
    const own = await db.show(s, t, note('Para Bruna'), [t.bruna])
    await remove(s, t.bruna)
    for (const table of [`${priv(s)}.table_show_people`, `${s}.show_signals`]) {
      expect(await count(`${table} where user_id = $1`, [t.bruna])).toBe(0)
      expect(await count(`${table} where user_id = $1`, [t.ilse])).toBe(1)
    }
    // Hers alone: it is not in the strip any more.
    await db.asUser(t.dm)
    expect((await db.rpc.dm(s, t.c)).live.map((x) => x.id)).toEqual([id])
    expect((await db.rpc.shown(s, t.c)).items.find((x) => x.id === own)!.people).toEqual([])
    await remove(s, t.dm)
    expect(await count(`${priv(s)}.table_shows where shown_by = $1`, [t.dm])).toBe(0)
    expect(await count(`${s}.show_signals where user_id = $1`, [t.dm])).toBe(0)
    await db.asUser(t.ilse)
    expect((await db.rpc.shown(s, t.c)).items).toMatchObject([
      { id, by: null, content: { body: 'Se queda' } },
    ])
  })

  it('a DM alone takes the campaign with everything', async () => {
    const dm = await db.user('olga')
    await db.asUser(dm)
    const c = await db.scalar(`select ${s}.create_campaign('Sin nadie') result`)
    await db.show(s, { c, dm }, note())
    await remove(s, dm)
    expect(await count(`${priv(s)}.table_shows where campaign_id = $1`, [c])).toBe(0)
  })

  it('what was not kept lasts thirty days after it was over; what is kept, stays', async () => {
    const t = await db.table(s)
    const make = async (keep: boolean, stop: boolean, days: number) => {
      const id = await db.show(s, t, note(), [t.bruna], keep)
      await db.asUser(t.dm)
      if (stop) await db.rpc.stop(s, t.c, id)
      await db.age(s, id, `${days} days`)
      return id
    }
    const rows = [
      await make(false, true, 31),
      await make(false, false, 31),
      await make(false, true, 29),
      await make(false, false, 29),
      await make(true, true, 400),
      await make(true, false, 31),
    ]
    expect(await prune(s)).toMatchObject({ table_shows: 2 })
    const left = await db.system<{ id: string }>(
      `select id from ${priv(s)}.table_shows where campaign_id = $1`,
      [t.c],
    )
    expect(new Set(left.map((x) => x.id))).toEqual(new Set(rows.slice(2)))
    expect(await prune(s)).toMatchObject({ table_shows: 0 })
  })
})

it('runs twice and changes nothing', async () => {
  const bodies = () =>
    db.value(
      `select string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text) result from pg_proc p
        where p.proname in ('delete_my_account','export_my_data','prune_stale_rows')`,
    )
  const before = await bodies()
  await db.asSystem()
  await db.db.exec(sqlOf(files.account))
  expect(await bodies()).toBe(before)
  for (const s of schemas) {
    expect(before.split(`update ${priv(s)}.table_shows set shown_by`)).toHaveLength(2)
    expect(before.split(`delete from ${priv(s)}.table_shows ts`)).toHaveLength(2)
  }
})

// Last: it replaces PRE.
it('a PRE refresh copies no row, and PRE works with functions and an index of its own', async () => {
  const t = await db.table('public')
  await db.show('public', t, note('Produccion'))
  await db.asSystem()
  await db.db.exec('begin isolation level repeatable read')
  const report = (
    await db.scalar<{ tables: { source: string; schemaOnly: boolean }[] }>(
      'select pre_admin.refresh(true,false) result',
    )
  ).tables
  await db.db.exec('commit')
  for (const source of [
    'private.table_shows',
    'private.table_show_people',
    'public.show_signals',
  ]) {
    expect(report.find((r) => r.source === source)).toMatchObject({ schemaOnly: true })
    const [schema, table] = source.split('.')
    expect(await count(`${schema === 'public' ? 'pre' : 'pre_private'}.${table}`, [])).toBe(0)
  }
  expect(await db.sees('pre', t.bruna)).toEqual([])
  await db.show('pre', t, note('Uno'), [t.bruna])
  await db.show('pre', t, note('Dos'))
  expect((await db.sees('pre', t.bruna)).map((x) => x.content)).toEqual([{ body: 'Dos' }])
  expect((await db.sees('public', t.bruna)).map((x) => x.content)).toEqual([{ body: 'Produccion' }])
  await expect(
    db.system(
      `insert into pre_private.table_show_people(show_id, campaign_id, user_id)
        select s.id, s.campaign_id, $1 from pre_private.table_shows s where s.ended_at is not null`,
      [t.bruna],
    ),
  ).rejects.toThrow(/duplicate key/)
  // The files run on a PRE that the copier made.
  for (const file of Object.values(files)) {
    await db.asSystem()
    await db.db.exec(sqlOf(file))
  }
  expect((await db.sees('pre', t.bruna)).map((x) => x.content)).toEqual([{ body: 'Dos' }])
})
