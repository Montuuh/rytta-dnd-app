import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  openStash,
  priv,
  schemas,
  sqlOf,
  type Row,
  type Schema,
  type StashDb,
} from './stash-fixture.ts'

// RYT-265: the stash in account deletion, the export and the daily retention.
const migration = '20270302150000_stash_account_data.sql'
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 300_000)
afterAll(() => db.db.close())

type Move = Row & { kind: string; item: string | null; character: string | null }
const exported = async (s: Schema, who: string) => {
  await db.asUser(who)
  return (await db.scalar<{ stash_moves: Move[] }>(`select ${s}.export_my_data() result`))
    .stash_moves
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
async function scene(s: Schema) {
  const t = await db.table(s)
  await db.asUser(t.dm)
  const rope = await db.define(s, t.c, { name: 'Rope' })
  const Bruna = t.characters.Bruna!
  const Ilse = t.characters.Ilse!
  const stack = await db.stack(s, t.c, Bruna, rope, 3)
  await db.award(s, t, Bruna, 50)
  await db.asUser(t.bruna)
  const left = await db.rpc.leave(s, t.c, Bruna, [{ item_id: stack, quantity: 2 }])
  await db.rpc.gold(s, t.c, Bruna, 30)
  const lot = left.stash.lots[0]!.id
  await db.asUser(t.ilse)
  await db.rpc.take(s, t.c, Ilse, [{ lot_id: lot, quantity: 1 }])
  return { ...t, rope, Bruna, Ilse, lot }
}

// PRE first: deleting an account in production removes the Auth user they share.
describe.each(['pre', 'public'] as const)('%s: account data of the stash', (s) => {
  it('exports the own moves only, without accounts, and without names after leaving', async () => {
    const t = await scene(s)
    const own = {
      campaign_id: t.c,
      character_id: t.Bruna,
      character: 'Bruna',
      as_dm: false,
      created_at: expect.any(String) as unknown,
    }
    const mine = await exported(s, t.bruna)
    expect(mine).toEqual([
      { ...own, kind: 'left', item: 'Rope', quantity: 2, gold: null },
      { ...own, kind: 'gold_in', item: null, quantity: null, gold: 30 },
    ])
    expect(JSON.stringify(mine)).not.toContain(t.bruna)
    expect((await exported(s, t.ilse)).map((m) => [m.kind, m.character])).toEqual([
      ['took', 'Ilse'],
    ])
    expect(await exported(s, t.dm)).toEqual([])
    expect(await exported(s, t.outsider)).toEqual([])
    await db.role(s, t.c, t.dm, t.bruna, null)
    expect((await exported(s, t.bruna)).map((m) => [m.kind, m.item, m.character])).toEqual([
      ['left', null, null],
      ['gold_in', null, null],
    ])
  })

  it('deletes the account and leaves the things, the gold and the moves, signed by the character', async () => {
    const t = await scene(s)
    await remove(s, t.bruna)
    expect(
      await db.system(
        `select kind, actor_id, character_id from ${priv(s)}.stash_moves where campaign_id = $1 order by created_at`,
        [t.c],
      ),
    ).toEqual([
      { kind: 'left', actor_id: null, character_id: t.Bruna },
      { kind: 'gold_in', actor_id: null, character_id: t.Bruna },
      { kind: 'took', actor_id: t.ilse, character_id: t.Ilse },
    ])
    await db.asUser(t.ilse)
    const stash = await db.rpc.get(s, t.c)
    expect(stash.gold).toBe(30)
    expect(stash.lots.map((l) => l.quantity)).toEqual([1])
    expect(stash.moves.find((m) => m.kind === 'left')!.who).toEqual({
      character_id: t.Bruna,
      name: 'Bruna',
      me: false,
    })
    // Its character is the DM's again, with what it carried.
    expect((await db.satchel(s, t.Bruna)).map((i) => i.quantity)).toEqual([1])
  })

  it('prunes moves of things past 180 days and the newest 500, whole requests, and never a thing or gold', async () => {
    const t = await scene(s)
    const moves = () =>
      db.system<{ kind: string; n: number }>(
        `select kind, count(*)::int n from ${priv(s)}.stash_moves where campaign_id = $1 group by kind order by kind`,
        [t.c],
      )
    // Old, but among the newest 500: nothing goes.
    await db.system(
      `update ${priv(s)}.stash_moves set created_at = now() - interval '400 days' where campaign_id = $1`,
      [t.c],
    )
    expect(await prune(s)).toMatchObject({ stash_moves: 0, stash_lots: 0 })

    // 499 newer of a year ago, then one request of three that straddles the 500th, one at 181 days and one at 179.
    const spent = await db.value(
      `insert into ${priv(s)}.stash_lots(campaign_id, definition_id, quantity, source) values ($1,$2,0,'shop') returning id result`,
      [t.c, t.rope],
    )
    const add = (lot: string, group: string, days: number, times: number) =>
      db.system(
        `insert into ${priv(s)}.stash_moves(campaign_id, group_id, kind, lot_id, quantity, by_dm, created_at)
          select $1, $2, 'loot', $3, 1, true, now() - make_interval(days => $4) from generate_series(1, $5)`,
        [t.c, group, lot, days, times],
      )
    const kept = randomUUID()
    const straddles = randomUUID()
    const gone = randomUUID()
    await add(t.lot, randomUUID(), 179, 499)
    await add(t.lot, straddles, 181, 3)
    await add(spent, gone, 182, 1)
    expect(await prune(s)).toMatchObject({ stash_moves: 3, stash_lots: 1 })
    const left = (group: string) =>
      db.value<number>(
        `select count(*)::int result from ${priv(s)}.stash_moves where group_id = $1`,
        [group],
      )
    expect([await left(straddles), await left(gone)]).toEqual([3, 0])
    expect(await moves()).toEqual([
      { kind: 'gold_in', n: 1 },
      { kind: 'loot', n: 502 },
    ])
    // 600 of 179 days ago stay: too young. The things and the gold were never touched.
    await add(t.lot, kept, 179, 101)
    expect(await prune(s)).toMatchObject({ stash_moves: 3, stash_lots: 0 })
    expect([await left(straddles), await left(kept)]).toEqual([0, 101])
    await db.asUser(t.dm)
    const stash = await db.rpc.get(s, t.c)
    expect([stash.gold, stash.lots.map((l) => [l.id, l.quantity])]).toEqual([30, [[t.lot, 1]]])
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
  await db.db.exec(sqlOf(migration))
  expect(await bodies()).toBe(before)
  expect(
    schemas.map((s) => before.split(`update ${priv(s)}.stash_moves set actor_id`).length),
  ).toEqual([2, 2])
})
