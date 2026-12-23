import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  json,
  openStash,
  priv,
  schemas,
  type Row,
  type Schema,
  type StashDb,
} from './stash-fixture.ts'

// RYT-265: the stash in the treasury. What the group owns together is counted, and gold that only changes
// place is neither income nor expense.
// The web's own schema, by a computed path: src/ is typed by another project.
const snapshotModule = '../../src/features/economy/domain/snapshot'
const { snapshotSchema } = (await import(/* @vite-ignore */ snapshotModule)) as {
  snapshotSchema: { safeParse: (raw: unknown) => { error?: { issues: unknown[] } } }
}
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 300_000)
afterAll(() => db.db.close())

type StashPart = {
  gold: number
  holdings: { definition_id: string; source: string; quantity: number }[]
  river: {
    from: string | null
    loot: number
    sale: number
    manual_in: number
    manual_out: number
  }[]
  reward_groups: number
}
type Snapshot = {
  stash: StashPart
  flows: { character_id: string; kind: string; gold_in: number; gold_out: number }[]
  river: { from: string | null; sources: Row; sinks: Row; transfers: number }[]
  definitions: { id: string; value_gp: number | null }[]
  holdings: Row[]
  reward_moments_since_level: number
}
const snapshot = async (s: Schema, t: { c: string; dm: string }) => {
  await db.asUser(t.dm)
  return db.scalar<Snapshot>(`select ${s}.get_economy_snapshot($1) result`, [t.c])
}
const level = async (s: Schema, t: { c: string; dm: string }, to: number) => {
  await db.asUser(t.dm)
  await db.db.query(`select ${s}.set_party_level($1,$2,$3)`, [t.c, to, randomUUID()])
}
async function scene(s: Schema) {
  const t = await db.table(s)
  await db.asUser(t.dm)
  const lamp = await db.define(s, t.c, { name: 'Lamp', value_gp: 12 })
  const relic = await db.define(s, t.c, { name: 'Relic' })
  return { ...t, lamp, relic, Bruna: t.characters.Bruna!, Ilse: t.characters.Ilse! }
}
type Scene = Awaited<ReturnType<typeof scene>>
const left = (definition_id: string, quantity: number) => ({
  stash: true,
  definition_id,
  quantity,
  revision: 0,
})
/** A shop that buys at half price and asks nobody. */
async function shop(s: Schema, t: Scene) {
  await db.asUser(t.dm)
  await db.modules(s, t.c, t.dm, ['party', 'inventory', 'shops'])
  return db.scalar(`select ${s}.save_shop($1,null,null,$2,$3) result`, [
    t.c,
    json({
      name: 'Salt Market',
      description: '',
      kind: 'general',
      resale_percent: 50,
      mode: 'auto',
      visibility: 'party',
      is_open: true,
    }),
    randomUUID(),
  ])
}

describe.each(schemas)('%s: the treasury', (s) => {
  it('has an empty stash before anybody uses it', async () => {
    const t = await scene(s)
    const read = await snapshot(s, t)
    expect(read.stash).toEqual({
      gold: 0,
      holdings: [],
      river: [{ from: null, loot: 0, sale: 0, manual_in: 0, manual_out: 0 }],
      reward_groups: 0,
    })
  })

  it('counts what is there, prices it, and tells what came from outside from what changed place', async () => {
    const t = await scene(s)
    const market = await shop(s, t)
    await db.award(s, t, t.Bruna, 100)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [left(t.lamp, 3), left(t.relic, 1)], { stash: 120 })
    await db.rpc.loot(s, t.c, [left(t.lamp, 1)])
    const lots = (await db.rpc.get(s, t.c)).lots
    const lamps = lots.find((l) => l.definition.id === t.lamp)!
    const before = await snapshot(s, t)

    // Changes of place: in, out and shared.
    await db.asUser(t.bruna)
    await db.rpc.gold(s, t.c, t.Bruna, 40)
    await db.rpc.gold(s, t.c, t.Bruna, -10)
    await db.rpc.share(s, t.c, [t.Bruna, t.Ilse], 150)
    const after = await snapshot(s, t)
    expect(after.flows).toEqual(before.flows)
    expect(after.river).toEqual(before.river)
    expect(after.stash.river).toEqual(before.stash.river)
    expect(after.stash.gold).toBe(0)

    // From and to nowhere, and a sale: 2 lamps at 6 for the stash.
    await db.asUser(t.dm)
    await db.rpc.gold(s, t.c, null, 50)
    await db.rpc.gold(s, t.c, null, -5)
    await db.asUser(t.bruna)
    await db.rpc.take(s, t.c, t.Bruna, [{ lot_id: lamps.id, quantity: 2 }])
    const sold = await db.scalar<{ order_id: string }>(
      `select ${s}.sell_to_shop($1,$2,$3,$4,'',$5,true) result`,
      [t.c, market, t.Bruna, json([{ definition_id: t.lamp, quantity: 2 }]), randomUUID()],
    )
    const read = await snapshot(s, t)
    expect(read.stash).toEqual({
      gold: 57,
      holdings: [
        { definition_id: t.lamp, source: 'dm', quantity: 2 },
        { definition_id: t.relic, source: 'dm', quantity: 1 },
      ].sort((a, b) => a.definition_id.localeCompare(b.definition_id)),
      river: [{ from: null, loot: 120, sale: 12, manual_in: 50, manual_out: 5 }],
      reward_groups: 1,
    })
    expect(read.flows).toEqual(before.flows)
    expect(read.river).toEqual(before.river)
    // Nobody carries the relic and it has no value: it is in the list all the same, once each.
    const ids = read.definitions.map((d) => d.id)
    expect(ids).toContain(t.relic)
    expect(new Set(ids).size).toBe(ids.length)
    expect(read.holdings).toEqual([])
    expect(read.reward_moments_since_level).toBe(1)

    // A sale undone is no sale.
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.revert_order($1,$2,'',$3)`, [t.c, sold.order_id, randomUUID()])
    expect((await snapshot(s, t)).stash).toMatchObject({ gold: 45, river: [{ sale: 0 }] })
  })

  it('cuts its river where the river of the purses is cut', async () => {
    const t = await scene(s)
    await level(s, t, 2)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { stash: 30 })
    await level(s, t, 3)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { stash: 7 })
    await db.rpc.loot(s, t.c, [], { stash: 8 })
    const read = await snapshot(s, t)
    expect(read.stash.river.map((r) => r.from)).toEqual(read.river.map((r) => r.from))
    expect(read.stash.river.map((r) => r.loot)).toEqual([30, 15])
    expect(read.stash.reward_groups).toBe(2)
    // The web that knows nothing of the stash reads the snapshot as ever.
    expect(snapshotSchema.safeParse(read).error?.issues ?? []).toEqual([])
    for (let to = 4; to <= 9; to++) await level(s, t, to)
    const later = await snapshot(s, t)
    expect(later.stash.river).toHaveLength(6)
    expect(later.stash.river.map((r) => r.from)).toEqual(later.river.map((r) => r.from))
    expect(later.stash.reward_groups).toBe(0)
  })

  it('is the DM of this campaign who reads it, and only its own stash', async () => {
    const t = await scene(s)
    const other = await scene(s)
    await db.asUser(other.dm)
    await db.rpc.loot(s, other.c, [left(other.lamp, 1)], { stash: 9 })
    expect((await snapshot(s, t)).stash).toMatchObject({ gold: 0, holdings: [] })
    for (const who of [t.bruna, t.outsider, other.dm]) {
      await db.asUser(who)
      await expect(db.scalar(`select ${s}.get_economy_snapshot($1) result`, [t.c])).rejects.toThrow(
        'Forbidden',
      )
      await expect(
        db.scalar(`select ${priv(s)}.economy_stash($1, now(), now()) result`, [t.c]),
      ).rejects.toThrow(/permission denied/)
    }
    await db.asRole('anon')
    await expect(db.scalar(`select ${s}.get_economy_snapshot($1) result`, [t.c])).rejects.toThrow(
      /permission denied/,
    )
  })
})
