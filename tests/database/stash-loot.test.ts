import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { json, openStash, priv, schemas, type Row, type StashDb } from './stash-fixture.ts'

// RYT-265: what the DM hands out to the stash and to who has not come, and what merging and archiving
// items means for the things in it.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 240000)
afterAll(() => db.db.close())

const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown

describe.each(schemas)('%s loot for the stash', (s) => {
  async function scene() {
    const t = await db.table(s)
    await db.asUser(t.dm)
    const potion = await db.define(s, t.c, { name: 'Potion', category: 'consumable' })
    const lamp = await db.define(s, t.c, { name: 'Lamp' })
    return {
      ...t,
      potion,
      lamp,
      Bruna: t.characters.Bruna!,
      Sael: t.characters.Sael!,
      Ilse: t.characters.Ilse!,
    }
  }
  const line = (where: Row, definition_id: string, quantity: number) => ({
    ...where,
    definition_id,
    quantity,
    revision: 0,
  })

  it('hands out to the stash, to people and to both in one batch, once', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const key = randomUUID()
    const lines = [
      line({ stash: true }, t.potion, 3),
      line({ character_id: t.Bruna }, t.potion, 1),
      line({ stash: true }, t.lamp, 1),
    ]
    const sent = await db.rpc.loot(
      s,
      t.c,
      lines,
      { stash: 120, reason: 'The salt gate' },
      null,
      key,
    )
    expect(sent).toEqual({
      allocations: [
        { stash: true, definition_id: t.potion, quantity: 3, event_id: uuid },
        { character_id: t.Bruna, definition_id: t.potion, quantity: 1, event_id: uuid },
        { stash: true, definition_id: t.lamp, quantity: 1, event_id: uuid },
      ],
      batch_id: null,
      gold: { group_id: key, reason: 'The salt gate', movements: [], stash: 120 },
    })
    expect(
      await db.rpc.loot(s, t.c, lines, { stash: 120, reason: 'The salt gate' }, null, key),
    ).toEqual(sent)
    await db.asUser(t.bruna)
    const seen = await db.rpc.get(s, t.c)
    expect(seen.gold).toBe(120)
    expect(seen.lots.map((l) => [l.definition.name, l.quantity, l.source]).sort()).toEqual([
      ['Lamp', 1, 'dm'],
      ['Potion', 3, 'dm'],
    ])
    expect(seen.moves.map((m) => [m.group_id, m.kind, m.who, m.quantity]).sort()).toEqual(
      [
        [key, 'loot', null, 1],
        [key, 'loot', null, 3],
      ].sort(),
    )
    expect((await db.satchel(s, t.Bruna)).map((i) => i.quantity)).toEqual([1])
    // A second batch grows the same lot. All to the stash, and only gold.
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.potion, 2)])
    await db.rpc.loot(s, t.c, [], { stash: 0.5 })
    const after = await db.rpc.get(s, t.c)
    expect([after.gold, after.lots.find((l) => l.definition.name === 'Potion')!.quantity]).toEqual([
      120.5, 5,
    ])
  })

  it('refuses a line for nobody, for two, or badly written, and keeps nothing of the batch', async () => {
    const t = await scene()
    const good = line({ stash: true }, t.potion, 1)
    const before = await db.picture(s, t.c)
    await db.asUser(t.dm)
    for (const bad of [
      line({}, t.potion, 1),
      line({ stash: true, character_id: t.Bruna }, t.potion, 1),
      line({ stash: false }, t.potion, 1),
      line({ stash: 'true' }, t.potion, 1),
      line({ stash: null }, t.potion, 1),
      line({ character_id: null }, t.potion, 1),
    ])
      await expect(db.rpc.loot(s, t.c, [bad])).rejects.toThrow('Invalid allocation')
    await expect(db.rpc.loot(s, t.c, [good, good])).rejects.toThrow('Duplicate allocation')
    await expect(db.rpc.loot(s, t.c, [good, line({ stash: true }, t.lamp, 0)])).rejects.toThrow(
      'Invalid quantity',
    )
    await expect(
      db.rpc.loot(s, t.c, [good, { ...line({ stash: true }, t.lamp, 1), revision: 4 }]),
    ).rejects.toThrow('Stale revision')
    for (const gold of [
      { stash: 5, lines: [{ character_id: t.Bruna, amount: 1 }] },
      { reason: 'nothing' },
      { stash: 0 },
      { stash: -1 },
      { stash: '5' },
      { stash: 0.001 },
      { stash: true },
    ])
      await expect(db.rpc.loot(s, t.c, [good], gold)).rejects.toThrow('Invalid request')
    await db.system(`update ${s}.item_definitions set archived = true where id = $1`, [t.lamp])
    await db.asUser(t.dm)
    await expect(db.rpc.loot(s, t.c, [good, line({ stash: true }, t.lamp, 1)])).rejects.toThrow(
      'Item unavailable',
    )
    for (const who of [t.bruna, t.outsider]) {
      await db.asUser(who)
      await expect(db.rpc.loot(s, t.c, [good])).rejects.toThrow('Forbidden')
    }
    await db.asRole('anon')
    await expect(db.rpc.loot(s, t.c, [good])).rejects.toThrow(/permission denied/)
    expect(await db.picture(s, t.c)).toBe(before)
  })

  it('refuses a whole batch when one thing more does not fit', async () => {
    const t = await scene()
    await db.system(
      `update ${priv(s)}.quota_limits set max_count = 1 where quota = 'stash_lots_per_campaign'`,
    )
    const before = await db.picture(s, t.c)
    await db.asUser(t.dm)
    await expect(
      db.rpc.loot(
        s,
        t.c,
        [
          line({ character_id: t.Bruna }, t.potion, 1),
          line({ stash: true }, t.potion, 1),
          line({ stash: true }, t.lamp, 1),
        ],
        { stash: 5 },
      ),
    ).rejects.toThrow('Stash full')
    expect(await db.picture(s, t.c)).toBe(before)
    await db.system(
      `update ${priv(s)}.quota_limits set max_count = 300 where quota = 'stash_lots_per_campaign'`,
    )
  })

  it('reaches who has not come, with things and gold, and never one in reserve', async () => {
    const t = await scene()
    const reserve = await db.own(s, t.c, t.bruna, 'Second')
    await db.absent(s, t, t.Sael, true)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ character_id: t.Sael }, t.potion, 2)], {
      lines: [{ character_id: t.Sael, amount: 10 }],
    })
    await db.scalar(`select ${s}.award_gold($1,$2,$3) result`, [
      t.c,
      json({ split: 'even', total: 20, characters: [t.Sael, t.Ilse], reason: 'Shared' }),
      randomUUID(),
    ])
    await db.award(s, t, t.Sael, 5)
    expect((await db.satchel(s, t.Sael)).map((i) => i.quantity)).toEqual([2])
    expect([await db.purse(s, t.Sael), await db.purse(s, t.Ilse)]).toEqual([25, 10])
    await db.asUser(t.dm)
    await expect(
      db.rpc.loot(s, t.c, [line({ character_id: reserve }, t.potion, 1)]),
    ).rejects.toThrow('Character unavailable')
    await expect(
      db.rpc.loot(s, t.c, [], { lines: [{ character_id: reserve, amount: 1 }] }),
    ).rejects.toThrow('Character unavailable')
    await expect(
      db.db.query(`select ${s}.award_gold($1,$2,$3)`, [
        t.c,
        json({ split: 'even', total: 20, characters: [reserve], reason: 'Shared' }),
        randomUUID(),
      ]),
    ).rejects.toThrow('Character unavailable')
  })

  it('answers a request of the web of before as it did, digest included', async () => {
    const t = await scene()
    const key = randomUUID()
    const lines = [line({ character_id: t.Bruna }, t.potion, 1)]
    const gold = { lines: [{ character_id: t.Bruna, amount: 3 }], reason: 'Old web' }
    await db.asUser(t.dm)
    const sent = await db.rpc.loot(s, t.c, lines, gold, 'Pack', key)
    expect(sent).toEqual({
      allocations: [
        { character_id: t.Bruna, definition_id: t.potion, quantity: 1, event_id: uuid },
      ],
      batch_id: uuid,
      gold: {
        group_id: key,
        reason: 'Old web',
        movements: [{ id: uuid, character_id: t.Bruna, delta: 3, balance_after: 3 }],
      },
    })
    const [kept] = await db.system<Row>(
      `select payload, $2::jsonb::text lines, $3::jsonb::text gold from ${priv(s)}.inventory_requests where request_id = $1`,
      [key, json(lines), json(gold)],
    )
    const digest = (text: unknown) => createHash('sha256').update(String(text)).digest('hex')
    expect(kept!.payload).toEqual([
      'distribute_loot',
      t.c,
      'Pack',
      digest(kept!.lines),
      digest(kept!.gold),
    ])
    expect(
      await db.value(
        `select count(*)::int result from ${priv(s)}.stash_moves where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(0)
  })

  it('keeps a batch with a line for the stash, and hides it from the web of before', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ character_id: t.Bruna }, t.potion, 1)], null, 'For Bruna')
    await db.rpc.loot(
      s,
      t.c,
      [line({ character_id: t.Bruna }, t.potion, 1), line({ stash: true }, t.lamp, 2)],
      null,
      'For all',
    )
    const names = async (extra = '') =>
      (
        await db.scalar<{ name: string; allocations: Row[] }[]>(
          `select ${s}.list_loot_batches($1,null${extra}) result`,
          [t.c],
        )
      ).map((b) => b.name)
    expect(await names()).toEqual(['For Bruna'])
    expect(await names(',null')).toEqual(['For Bruna'])
    expect((await names(',true')).sort()).toEqual(['For Bruna', 'For all'])
    const all = await db.scalar<{ name: string; allocations: Row[] }[]>(
      `select ${s}.list_loot_batches($1,null,true) result`,
      [t.c],
    )
    expect(all.find((b) => b.name === 'For all')!.allocations).toEqual([
      { character_id: t.Bruna, definition_id: t.potion, quantity: 1 },
      { stash: true, definition_id: t.lamp, quantity: 2 },
    ])
    for (const who of [t.bruna, t.outsider]) {
      await db.asUser(who)
      await expect(names(',true')).rejects.toThrow('Forbidden')
    }
  })

  it('shows the group the picture of an item once it is in the stash, also after it went', async () => {
    const t = await scene()
    const image = `${s}/${t.c}/${t.lamp}/${randomUUID()}.webp`
    await db.system(`update ${s}.item_definitions set image_path = $2 where id = $1`, [
      t.lamp,
      image,
    ])
    const reads = async (who: string) => {
      await db.asUser(who)
      return db.scalar<boolean>('select private.item_image_access($1,false) result', [image])
    }
    const shown = () =>
      db.value<boolean>(`select ${priv(s)}.mcp_picture_visible('item',$1,$2) result`, [t.c, t.lamp])
    expect([await reads(t.bruna), await reads(t.outsider), await shown()]).toEqual([
      false,
      false,
      false,
    ])
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.lamp, 1)])
    expect([await reads(t.bruna), await reads(t.outsider), await shown()]).toEqual([
      true,
      false,
      true,
    ])
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, [{ lot_id: (await db.rpc.get(s, t.c)).lots[0]!.id, quantity: 1 }])
    expect(await reads(t.bruna)).toBe(true)
    // Only its picture: the row of the storeroom stays closed.
    expect(
      (await db.db.query(`select id from ${s}.item_definitions where id = $1`, [t.lamp])).rows,
    ).toEqual([])
  })

  it('merges two items with units of both in the stash, and counts them before', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [
      line({ stash: true }, t.lamp, 2),
      line({ stash: true }, t.potion, 3),
    ])
    const named = await db.stack(s, t.c, t.Bruna, t.lamp, 4, { custom_name: 'Beacon' })
    await db.asUser(t.bruna)
    await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: named, quantity: 3 }])
    const lampLot = (await db.rpc.get(s, t.c)).lots.find(
      (l) => l.definition.name === 'Lamp' && !l.custom_name,
    )!
    await db.asUser(t.ilse)
    const took = await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lampLot.id, quantity: 1 }])
    await db.asUser(t.dm)
    expect(
      await db.scalar<Row>(`select ${s}.item_definition_impact($1,$2) result`, [t.c, t.lamp]),
    ).toMatchObject({ units: 2, holders: 2, stash_units: 4 })
    expect(
      await db.scalar<Row[]>(`select ${s}.storeroom_removal_impact($1,$2) result`, [t.c, [t.lamp]]),
    ).toEqual([expect.objectContaining({ id: t.lamp, holders: ['Bruna', 'Ilse'], stash_units: 4 })])
    await db.scalar(`select ${s}.merge_item_definitions($1,$2,$3,0,0,$4) result`, [
      t.c,
      t.lamp,
      t.potion,
      randomUUID(),
    ])
    const after = await db.rpc.get(s, t.c)
    expect(after.lots.map((l) => [l.definition.id, l.custom_name, l.quantity]).sort()).toEqual(
      [
        [t.potion, null, 4],
        [t.potion, 'Beacon', 3],
      ].sort(),
    )
    expect(after.moves.every((m) => m.item!.definition_id === t.potion)).toBe(true)
    // What was taken before the merge can still be given back.
    await db.asUser(t.ilse)
    expect((await db.rpc.giveBack(s, t.c, took.group_id, t.Ilse)).quantity).toBe(1)
    expect((await db.rpc.get(s, t.c)).lots.map((l) => l.quantity).sort()).toEqual([3, 5])
  })

  it('keeps an archived item leaving, travelling and coming back', async () => {
    const t = await scene()
    const item = await db.stack(s, t.c, t.Bruna, t.lamp, 1)
    await db.system(`update ${s}.item_definitions set archived = true where id = $1`, [t.lamp])
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }])
    await db.asUser(t.ilse)
    const took = await db.rpc.take(s, t.c, t.Ilse, [
      { lot_id: left.stash.lots[0]!.id, quantity: 1 },
    ])
    expect(
      (await db.rpc.giveBack(s, t.c, took.group_id, t.Ilse)).stash.lots[0]!.definition.archived,
    ).toBe(true)
  })
})
