import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { NewsRow } from '../../src/shared/api/news-functions.ts'
import { json, openStash, priv, schemas, type Row, type StashDb } from './stash-fixture.ts'

// RYT-273: one cart. New things and what the stash has, an amount of gold each, new or from the stash's purse,
// in one transaction; and the undo of its new gold.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
  await db.open()
}, 300_000)
afterAll(() => db.db.close())

const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown

describe.each(schemas)('%s the loot cart', (s) => {
  async function scene(gold = 100) {
    const t = await db.table(s)
    await db.asUser(t.dm)
    const potion = await db.define(s, t.c, { name: 'Potion', category: 'consumable' })
    const lamp = await db.define(s, t.c, { name: 'Lamp' })
    const Bruna = t.characters.Bruna!
    await db.stack(s, t.c, Bruna, lamp, 5, {
      custom_name: 'Beacon',
      source: 'shop',
      notes: 'Oiled',
    })
    const [stack] = await db.satchel(s, Bruna)
    await db.asUser(t.bruna)
    await db.rpc.leave(s, t.c, Bruna, [{ item_id: stack!.id, quantity: 4 }])
    await db.asUser(t.dm)
    if (gold) await db.rpc.gold(s, t.c, null, gold)
    const [lot] = await db.lotsOf(s, t.c)
    return {
      ...t,
      potion,
      lamp,
      lot: lot!.id,
      Bruna,
      Ilse: t.characters.Ilse!,
      Sael: t.characters.Sael!,
    }
  }
  const fresh = (where: Row, definition_id: string, quantity: number) => ({
    ...where,
    definition_id,
    quantity,
    revision: 0,
  })
  const undo = (c: string, group: string, key: string = randomUUID()) =>
    db.scalar<Row & { movements: Row[]; promise: Row | null }>(
      `select ${s}.undo_gold($1,$2,$3) result`,
      [c, group, key],
    )
  const news = async (c: string, who: string) => {
    await db.asUser(who)
    return (
      await db.scalar<{ rows: NewsRow[] }>(`select ${s}.list_my_news($1,null,50) result`, [c])
    ).rows
  }
  const units = async (c: string) => (await db.lotsOf(s, c)).map((lot) => lot.quantity)

  it('hands out new things, things of the stash and an amount each, once', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const key = randomUUID()
    const lines = [
      fresh({ character_id: t.Bruna }, t.potion, 1),
      fresh({ stash: true }, t.potion, 2),
      { character_id: t.Ilse, lot_id: t.lot, quantity: 1 },
      { character_id: t.Bruna, lot_id: t.lot, quantity: 2 },
    ]
    const gold = {
      lines: [
        { character_id: t.Bruna, amount: 41 },
        { character_id: t.Ilse, amount: 30 },
      ],
      stash: 2,
      from_stash: [{ character_id: t.Ilse, amount: 60 }],
      reason: 'The lighthouse',
    }
    const sent = await db.rpc.loot(s, t.c, lines, gold, null, key)
    expect(sent.gold).toMatchObject({ group_id: key, stash: 2, from_stash: 60 })
    expect(sent.gold!.movements.map((m) => [m.character_id, m.delta]).sort()).toEqual(
      [
        [t.Bruna, 41],
        [t.Ilse, 30],
        [t.Ilse, 60],
      ].sort(),
    )
    expect(sent.allocations).toHaveLength(4)
    expect(sent.allocations).toContainEqual({
      character_id: t.Ilse,
      lot_id: t.lot,
      definition_id: t.lamp,
      quantity: 1,
      event_id: uuid,
    })
    expect(await db.rpc.loot(s, t.c, lines, gold, null, key)).toEqual(sent)
    const stash = await db.rpc.get(s, t.c)
    expect(stash.gold).toBe(42)
    expect(stash.lots.map((lot) => [lot.definition.name, lot.quantity]).sort()).toEqual([
      ['Lamp', 1],
      ['Potion', 2],
    ])
    expect([await db.purse(s, t.Bruna), await db.purse(s, t.Ilse)]).toEqual([41, 90])
    // What it was goes with it: its name, its note and where it came from.
    expect(await db.satchel(s, t.Ilse)).toEqual([
      expect.objectContaining({
        definition_id: t.lamp,
        custom_name: 'Beacon',
        notes: 'Oiled',
        source: 'shop',
        quantity: 1,
      }),
    ])
    expect(
      stash.moves
        .filter((m) => m.group_id === key && m.kind === 'took')
        .map((m) => [m.who?.character_id, m.quantity])
        .sort(),
    ).toEqual(
      [
        [t.Bruna, 2],
        [t.Ilse, 1],
      ].sort(),
    )
    expect(
      stash.gold_moves
        .filter((m) => m.group_id === key)
        .map((m) => [m.kind, m.gold, m.who?.character_id ?? null])
        .sort(),
    ).toEqual(
      [
        ['gold_loot', 2, null],
        ['gold_out', -60, t.Ilse],
      ].sort(),
    )
    // Gold of the group is no income: it reads as moved, and the new one as loot.
    expect(
      await db.system(
        `select kind, delta::float8 delta from ${s}.gold_movements where group_id = $1 and character_id = $2 order by kind`,
        [key, t.Ilse],
      ),
    ).toEqual([
      { kind: 'loot', delta: 30 },
      { kind: 'stash', delta: 60 },
    ])
  })

  it('tells each person in one row what they got, wherever it came from', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(
      s,
      t.c,
      [
        fresh({ character_id: t.Ilse }, t.potion, 1),
        { character_id: t.Ilse, lot_id: t.lot, quantity: 1 },
      ],
      {
        lines: [{ character_id: t.Ilse, amount: 5 }],
        from_stash: [{ character_id: t.Ilse, amount: 7 }],
      },
    )
    const rows = await news(t.c, t.ilse)
    expect(rows.map((row) => row.kind)).toEqual(['item_received'])
    const payload = rows[0]!.payload as unknown as { items: Row[]; gold: Row }
    expect(payload.items.map((item) => item.name).sort()).toEqual(['Lamp', 'Potion'])
    expect(payload.gold).toMatchObject({ delta: 12, balance_after: 12 })
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { from_stash: [{ character_id: t.Bruna, amount: 3 }] })
    expect((await news(t.c, t.bruna))[0]).toMatchObject({
      kind: 'gold_changed',
      payload: { delta: 3, movement: 'stash_share' },
    })
  })

  it('gives everything or nothing: what is not there refuses the whole cart', async () => {
    const t = await scene(10)
    const good = fresh({ character_id: t.Bruna }, t.potion, 1)
    const lot = (over: Row) => ({ character_id: t.Ilse, lot_id: t.lot, quantity: 1, ...over })
    const before = await db.picture(s, t.c)
    await db.asUser(t.dm)
    await expect(db.rpc.loot(s, t.c, [good, lot({ quantity: 5 })])).rejects.toThrow(
      'Insufficient quantity',
    )
    // Between two people too: the lot has 4.
    await expect(
      db.rpc.loot(s, t.c, [lot({ quantity: 3 }), lot({ character_id: t.Bruna, quantity: 2 })]),
    ).rejects.toThrow('Insufficient quantity')
    await expect(db.rpc.loot(s, t.c, [good, lot({ lot_id: randomUUID() })])).rejects.toThrow(
      'Item unavailable',
    )
    await expect(
      db.rpc.loot(s, t.c, [good], { from_stash: [{ character_id: t.Ilse, amount: 11 }] }),
    ).rejects.toThrow('Insufficient gold')
    // The new gold of the same cart is not lent to it.
    await expect(
      db.rpc.loot(s, t.c, [], { stash: 50, from_stash: [{ character_id: t.Ilse, amount: 11 }] }),
    ).rejects.toThrow('Insufficient gold')
    for (const bad of [
      lot({ quantity: '1' }),
      lot({ revision: 0 }),
      lot({ definition_id: t.potion }),
      lot({ character_id: null }),
      { lot_id: t.lot, quantity: 1 },
      { stash: true, lot_id: t.lot, quantity: 1 },
      { character_id: t.Ilse, lot_id: null, quantity: 1 },
    ])
      await expect(db.rpc.loot(s, t.c, [bad])).rejects.toThrow('Invalid allocation')
    await expect(db.rpc.loot(s, t.c, [lot({}), lot({})])).rejects.toThrow('Duplicate allocation')
    await expect(db.rpc.loot(s, t.c, [lot({ quantity: 0 })])).rejects.toThrow('Invalid quantity')
    for (const gold of [
      { award: true },
      { award: 'yes', stash: 1 },
      { award: true, from_stash: [{ character_id: t.Ilse, amount: 1 }] },
      { from_stash: [] },
      { from_stash: 4 },
      { stash: 1, quest_id: 'x' },
    ])
      await expect(db.rpc.loot(s, t.c, [good], gold)).rejects.toThrow('Invalid request')
    await expect(db.rpc.loot(s, t.c, [good], { stash: 1, quest_id: randomUUID() })).rejects.toThrow(
      'Quest unavailable',
    )
    // A saved batch is what comes from the storeroom.
    await expect(db.rpc.loot(s, t.c, [lot({})], null, 'Mine')).rejects.toThrow(
      'Invalid allocations',
    )
    expect(await db.picture(s, t.c)).toBe(before)
  })

  it('is the DM’s alone, and never reaches another campaign', async () => {
    const t = await scene()
    const other = await scene()
    const lines = [{ character_id: t.Ilse, lot_id: t.lot, quantity: 1 }]
    const gold = { from_stash: [{ character_id: t.Ilse, amount: 1 }] }
    const admin = await db.user('admin')
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    const removed = await db.user('removed')
    await db.join(s, t.c, t.dm, removed)
    await db.role(s, t.c, t.dm, removed, null)
    const before = [await db.picture(s, t.c), await db.picture(s, other.c)]
    for (const who of [t.bruna, t.outsider, removed, admin, other.dm]) {
      await db.asUser(who)
      await expect(db.rpc.loot(s, t.c, lines, gold)).rejects.toThrow('Forbidden')
      await expect(undo(t.c, randomUUID())).rejects.toThrow('Forbidden')
    }
    await db.asRole('anon')
    await expect(db.rpc.loot(s, t.c, lines, gold)).rejects.toThrow(/permission denied/)
    await expect(undo(t.c, randomUUID())).rejects.toThrow(/permission denied/)
    await db.asUser(t.dm)
    await expect(
      db.rpc.loot(s, t.c, [{ character_id: t.Ilse, lot_id: other.lot, quantity: 1 }]),
    ).rejects.toThrow('Item unavailable')
    await expect(
      db.rpc.loot(s, t.c, [{ character_id: other.Ilse, lot_id: t.lot, quantity: 1 }]),
    ).rejects.toThrow('Character unavailable')
    await expect(
      db.rpc.loot(s, t.c, [], { from_stash: [{ character_id: other.Ilse, amount: 1 }] }),
    ).rejects.toThrow('Character unavailable')
    const promise = randomUUID()
    await db.asUser(other.dm)
    await db.scalar(`select ${s}.save_reward_promise($1,$2,0,$3,$4) result`, [
      other.c,
      promise,
      json({ gold: 5, items_note: '', promised_by: '' }),
      randomUUID(),
    ])
    await db.asUser(t.dm)
    await expect(db.rpc.loot(s, t.c, [], { stash: 5, promise_id: promise })).rejects.toThrow(
      'Promise unavailable',
    )
    expect([await db.picture(s, t.c), await db.picture(s, other.c)]).toEqual(before)
  })

  it('reaches who has not come, never one in reserve', async () => {
    const t = await scene()
    const reserve = await db.own(s, t.c, t.bruna, 'Second')
    await db.absent(s, t, t.Sael, true)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [{ character_id: t.Sael, lot_id: t.lot, quantity: 1 }], {
      from_stash: [{ character_id: t.Sael, amount: 4 }],
    })
    expect([(await db.satchel(s, t.Sael)).length, await db.purse(s, t.Sael)]).toEqual([1, 4])
    await db.asUser(t.dm)
    await expect(
      db.rpc.loot(s, t.c, [{ character_id: reserve, lot_id: t.lot, quantity: 1 }]),
    ).rejects.toThrow('Character unavailable')
  })

  it('keeps as a batch only what comes from the storeroom', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(
      s,
      t.c,
      [
        fresh({ character_id: t.Bruna }, t.potion, 1),
        { character_id: t.Ilse, lot_id: t.lot, quantity: 1 },
      ],
      null,
      'Chest',
    )
    const [batch] = await db.scalar<{ allocations: Row[] }[]>(
      `select ${s}.list_loot_batches($1,null,true) result`,
      [t.c],
    )
    expect(batch!.allocations).toEqual([
      { character_id: t.Bruna, definition_id: t.potion, quantity: 1 },
    ])
  })

  it('pays a promise with its quest, and undoing the gold opens it again', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const promise = randomUUID()
    await db.scalar(`select ${s}.save_reward_promise($1,$2,0,$3,$4) result`, [
      t.c,
      promise,
      json({ gold: 100, items_note: '', promised_by: '' }),
      randomUUID(),
    ])
    const key = randomUUID()
    const gold = {
      lines: [
        { character_id: t.Bruna, amount: 49 },
        { character_id: t.Ilse, amount: 49 },
      ],
      stash: 2,
      award: true,
      promise_id: promise,
      reason: 'The keeper',
    }
    const paid = await db.rpc.loot(s, t.c, [], gold, null, key)
    expect(paid.gold).toMatchObject({ promise: { id: promise, status: 'paid', paid_group: key } })
    expect(
      await db.system(
        `select distinct kind, promise_id from ${s}.gold_movements where group_id = $1`,
        [key],
      ),
    ).toEqual([{ kind: 'award', promise_id: promise }])
    await db.asUser(t.dm)
    await expect(db.rpc.loot(s, t.c, [], gold)).rejects.toThrow('Invalid state')
    const back = randomUUID()
    const undone = await undo(t.c, key, back)
    expect(undone).toMatchObject({ kind: 'undo', promise: { id: promise, status: 'open' } })
    expect(await undo(t.c, key, back)).toEqual(undone)
    await expect(undo(t.c, key)).rejects.toThrow('Already undone')
    expect([
      await db.purse(s, t.Bruna),
      await db.purse(s, t.Ilse),
      Number(
        await db.value(`select gold result from ${priv(s)}.stashes where campaign_id = $1`, [t.c]),
      ),
    ]).toEqual([0, 0, 100])
  })

  it('undoes what went to the stash alone, with what the table heard of it', async () => {
    const t = await scene(0)
    await db.asUser(t.dm)
    const river = async () => {
      await db.asUser(t.dm)
      const { stash } = await db.scalar<{ stash: { river: Row[]; reward_groups: number } }>(
        `select ${s}.get_economy_snapshot($1) result`,
        [t.c],
      )
      const { loot, manual_out } = stash.river.at(-1)!
      return [loot, manual_out, stash.reward_groups]
    }
    const alone = randomUUID()
    await db.rpc.loot(s, t.c, [], { stash: 20 }, null, alone)
    const both = randomUUID()
    await db.rpc.loot(s, t.c, [fresh({ stash: true }, t.potion, 1)], { stash: 5 }, null, both)
    expect((await news(t.c, t.ilse)).map((row) => row.kind)).toEqual(['stash_left', 'stash_left'])
    expect(await river()).toEqual([25, 0, 2])
    await undo(t.c, alone)
    await undo(t.c, both)
    const left = await news(t.c, t.ilse)
    expect(left).toHaveLength(1)
    expect(left[0]!.payload).not.toHaveProperty('gold')
    // It never came: neither income nor expense.
    expect(await river()).toEqual([0, 0, 0])
    expect((await db.rpc.get(s, t.c)).gold).toBe(0)
  })

  it('refuses to undo what is spent, and a cart that took gold of the stash', async () => {
    const t = await scene(0)
    await db.asUser(t.dm)
    const key = randomUUID()
    await db.rpc.loot(
      s,
      t.c,
      [],
      { stash: 20, lines: [{ character_id: t.Bruna, amount: 5 }] },
      null,
      key,
    )
    await db.rpc.gold(s, t.c, null, -1)
    const spent = await db.picture(s, t.c)
    await db.asUser(t.dm)
    await expect(undo(t.c, key)).rejects.toThrow('Insufficient gold')
    expect(await db.picture(s, t.c)).toBe(spent)
    await db.asUser(t.dm)
    const shared = randomUUID()
    await db.rpc.loot(
      s,
      t.c,
      [],
      { from_stash: [{ character_id: t.Ilse, amount: 5 }] },
      null,
      shared,
    )
    await expect(undo(t.c, shared)).rejects.toThrow('Invalid state')
    // Nor what somebody put in by hand.
    const own = randomUUID()
    await db.rpc.gold(s, t.c, null, 3, own)
    await expect(undo(t.c, own)).rejects.toThrow('Invalid request')
    expect(await units(t.c)).toEqual([4])
  })

  it('lets no token take from the stash, neither handing out nor undoing', async () => {
    const t = await scene()
    const key = randomUUID()
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { stash: 5 }, null, key)
    const before = await db.picture(s, t.c)
    await db.asUser(t.dm, { client_id: randomUUID() })
    for (const [lines, gold] of [
      [[{ character_id: t.Ilse, lot_id: t.lot, quantity: 1 }], null],
      [[], { from_stash: [{ character_id: t.Ilse, amount: 1 }] }],
    ] as const)
      await expect(db.rpc.loot(s, t.c, lines, gold)).rejects.toThrow('Forbidden')
    await expect(undo(t.c, key)).rejects.toThrow('Forbidden')
    expect(await db.picture(s, t.c)).toBe(before)
    // Whoever approves it in the application reads all that it takes back.
    const preview = await db.value<Row[]>(
      `select ${priv(s)}.mcp_pending_preview_base('undo_gold', $1, $2) -> 'fields' result`,
      [t.c, json({ group: key })],
    )
    expect(json(preview)).toContain('Stash 5.00 gp')
  })

  it('takes a request id for one thing only, and remembers what the stash gave', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const [first, second] = [randomUUID(), randomUUID()]
    await db.rpc.loot(s, t.c, [], { stash: 5 }, null, first)
    await db.rpc.loot(s, t.c, [], { stash: 6 }, null, second)
    await expect(undo(t.c, first, first)).rejects.toThrow('Request mismatch')
    await expect(undo(t.c, first, second)).rejects.toThrow('Request mismatch')
    const mixed = randomUUID()
    await db.rpc.loot(
      s,
      t.c,
      [],
      {
        lines: [{ character_id: t.Bruna, amount: 5 }],
        from_stash: [{ character_id: t.Ilse, amount: 5 }],
      },
      null,
      mixed,
    )
    await db.system(`delete from ${s}.gold_movements where group_id = $1 and kind = 'stash'`, [
      mixed,
    ])
    await db.asUser(t.dm)
    await expect(undo(t.c, mixed)).rejects.toThrow('Invalid state')
  })

  it('leaves no new door open', async () => {
    const granted = await db.system<{ who: string }>(
      `select r.rolname who from pg_roles r where r.rolname in ('anon', 'authenticated')
        and has_function_privilege(r.oid,
          '${priv(s)}.stash_gold(uuid,numeric,text,uuid,uuid,uuid,boolean,jsonb)', 'execute')`,
    )
    expect(granted).toEqual([])
  })
})
