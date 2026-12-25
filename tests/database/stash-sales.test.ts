import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  json,
  openStash,
  priv,
  schemas,
  type Order,
  type Row,
  type StashDb,
} from './stash-fixture.ts'

// RYT-265: a sale whose gold is for the stash, in the three ways a sale is paid, and its undo.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 240000)
afterAll(() => db.db.close())

describe.each(schemas)('%s sales for the stash', (s) => {
  async function scene(mode: 'auto' | 'approval') {
    const t = await db.table(s)
    await db.named(s, t.dm, `olga_${mode}_${randomUUID().slice(0, 6)}`)
    const bow = await db.define(s, t.c, {
      name: 'Longbow',
      category: 'weapon',
      slot_kind: 'two_hands',
      value_gp: 50,
    })
    const rope = await db.define(s, t.c, { name: 'Rope', value_gp: 2 })
    const shop = await db.scalar(`select ${s}.save_shop($1,null,null,$2,$3) result`, [
      t.c,
      json({ name: 'Market', visibility: 'party', mode, resale_percent: 50 }),
      randomUUID(),
    ])
    const Ilse = t.characters.Ilse!
    await db.stack(s, t.c, Ilse, bow, 3)
    await db.stack(s, t.c, Ilse, rope, 4)
    const sell = (
      lines: unknown,
      toStash?: boolean | null,
      key: string = randomUUID(),
      who: string = Ilse,
    ) =>
      toStash === undefined
        ? db.scalar<Order>(`select ${s}.sell_to_shop($1,$2,$3,$4,'',$5) result`, [
            t.c,
            shop,
            who,
            json(lines),
            key,
          ])
        : db.scalar<Order>(`select ${s}.sell_to_shop($1,$2,$3,$4,'',$5,$6) result`, [
            t.c,
            shop,
            who,
            json(lines),
            key,
            toStash,
          ])
    const respond = (order: string, decision: string, prices: unknown = null) =>
      db.scalar<Order>(`select ${s}.respond_order($1,$2,$3,$4,null,$5) result`, [
        t.c,
        order,
        decision,
        prices === null ? null : json(prices),
        randomUUID(),
      ])
    const revert = (order: string) =>
      db.scalar<Order & { refunded: number }>(`select ${s}.revert_order($1,$2,null,$3) result`, [
        t.c,
        order,
        randomUUID(),
      ])
    const orders = (character: string | null) =>
      db.scalar<(Row & { id: string; lines: { id: string }[] })[]>(
        `select ${s}.list_shop_orders($1,$2) result`,
        [t.c, character],
      )
    const units = async () =>
      (await db.satchel(s, Ilse))
        .filter((i) => i.definition_id === bow)
        .reduce((n, i) => n + i.quantity, 0)
    return { ...t, Ilse, bow, rope, shop, sell, respond, revert, orders, units }
  }

  it('pays the stash at once, says whose sale it was, and the seller as always without the choice', async () => {
    const t = await scene('auto')
    await db.asUser(t.ilse)
    const key = randomUUID()
    const lines = [{ definition_id: t.bow, quantity: 1 }]
    const sold = await t.sell(lines, true, key)
    expect(sold).toMatchObject({ status: 'completed', total: 25, gold: 0 })
    expect(await t.sell(lines, true, key)).toEqual(sold)
    // The choice is part of the request.
    await expect(t.sell(lines, false, key)).rejects.toThrow('Request mismatch')
    await expect(t.sell(lines, undefined, key)).rejects.toThrow('Request mismatch')
    const seen = await db.rpc.get(s, t.c)
    expect(seen.gold).toBe(25)
    expect(seen.gold_moves).toEqual([
      expect.objectContaining({
        kind: 'sold',
        gold: 25,
        quantity: 1,
        by_dm: false,
        returnable: 0,
        who: { character_id: t.Ilse, name: 'Ilse', me: true },
        item: expect.objectContaining({ definition_id: t.bow, name: 'Longbow' }),
      }),
    ])
    // Several things: how many, and no name.
    await t.sell(
      [
        { definition_id: t.bow, quantity: 1 },
        { definition_id: t.rope, quantity: 2 },
      ],
      true,
    )
    expect((await db.rpc.get(s, t.c)).gold_moves[0]).toMatchObject({
      kind: 'sold',
      gold: 27,
      quantity: 3,
      item: null,
    })
    // Today's web: same payload, same purse.
    const old = randomUUID()
    expect(await t.sell([{ definition_id: t.rope, quantity: 1 }], undefined, old)).toMatchObject({
      total: 1,
      gold: 1,
    })
    expect(await t.sell([{ definition_id: t.rope, quantity: 1 }], null, old)).toMatchObject({
      total: 1,
      gold: 1,
    })
    const payload = await db.value<unknown[]>(
      `select payload result from ${priv(s)}.inventory_requests where request_id = $1`,
      [old],
    )
    expect(payload).toEqual([
      'sell',
      t.c,
      t.shop,
      t.Ilse,
      [{ quantity: 1, definition_id: t.rope }],
      '',
    ])
    await db.asUser(t.ilse)
    expect((await t.orders(t.Ilse)).map((o) => o.pays_stash)).toEqual([false, true, true])
    expect((await db.rpc.get(s, t.c)).gold).toBe(52)
    // Only a sale can say it.
    await expect(
      db.system(
        `insert into ${s}.shop_orders(campaign_id, shop_id, character_id, kind, status, pays_stash) values ($1,$2,$3,'purchase','pending',true)`,
        [t.c, t.shop, t.Ilse],
      ),
    ).rejects.toThrow(/shop_orders_pays_stash/)
  })

  it('lets nobody else sell, for the stash or not', async () => {
    const t = await scene('auto')
    const lines = [{ definition_id: t.bow, quantity: 1 }]
    for (const who of [t.bruna, t.outsider]) {
      await db.asUser(who)
      await expect(t.sell(lines, true)).rejects.toThrow('Forbidden')
    }
    await db.asRole('anon')
    await expect(t.sell(lines, true)).rejects.toThrow(/permission denied/)
    await db.asUser(t.ilse)
    await expect(t.sell([{ definition_id: t.bow, quantity: 4 }], true)).rejects.toThrow(
      'Insufficient items',
    )
    expect([(await db.rpc.get(s, t.c)).gold, await t.units()]).toEqual([0, 3])
  })

  it('refuses the stash a sale by a character in reserve or archived, and still replays one made in play', async () => {
    const t = await scene('auto')
    const spare = await db.own(s, t.c, t.ilse, 'Spare')
    await db.stack(s, t.c, spare, t.bow, 2)
    const lines = [{ definition_id: t.bow, quantity: 1 }]
    const key = randomUUID()
    await db.asUser(t.ilse)
    const sold = await t.sell(lines, true, key)
    await expect(t.sell(lines, true, randomUUID(), spare)).rejects.toThrow('Character unavailable')
    // The one who sold is in reserve now: the retry answers the same, another sale is refused.
    await db.db.query(`select ${s}.set_active_character($1,$2)`, [t.c, spare])
    const before = await db.picture(s, t.c)
    await db.asUser(t.ilse)
    expect(await t.sell(lines, true, key)).toEqual(sold)
    await expect(t.sell(lines, true)).rejects.toThrow('Character unavailable')
    expect(await db.picture(s, t.c)).toBe(before)
    // Archived: neither its Player nor the DM.
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.archive_character($1,$2)`, [t.c, t.Ilse])
    for (const who of [t.ilse, t.dm]) {
      await db.asUser(who)
      await expect(t.sell(lines, true)).rejects.toThrow('Character unavailable')
    }
    expect((await db.rpc.get(s, t.c)).gold).toBe(25)
    await db.asUser(t.ilse)
    expect(await t.sell(lines, true, key)).toEqual(sold)
  })

  it('pays the stash when the DM approves, also with the seller absent, and names the seller', async () => {
    const t = await scene('approval')
    await db.asUser(t.ilse)
    const asked = await t.sell([{ definition_id: t.bow, quantity: 1 }], true)
    expect(asked).toMatchObject({ status: 'pending' })
    expect((await db.rpc.get(s, t.c)).gold).toBe(0)
    await db.asUser(t.dm)
    expect((await t.orders(null))[0]).toMatchObject({ id: asked.order_id, pays_stash: true })
    await db.absent(s, t, t.Ilse, true)
    expect(await t.respond(asked.order_id, 'approve')).toMatchObject({
      status: 'completed',
      gold: 0,
    })
    const seen = await db.rpc.get(s, t.c)
    expect(seen.gold).toBe(25)
    expect(seen.gold_moves[0]).toMatchObject({
      kind: 'sold',
      by_dm: false,
      who: { name: 'Ilse', me: false },
    })
    expect(
      await db.value(
        `select actor_id result from ${priv(s)}.stash_moves where campaign_id = $1 and kind = 'sold'`,
        [t.c],
      ),
    ).toBe(t.ilse)
  })

  it('pays the stash with an accepted counter offer, and nothing when it is refused or cancelled', async () => {
    const t = await scene('approval')
    const ask = async () => {
      await db.asUser(t.ilse)
      const order = (await t.sell([{ definition_id: t.bow, quantity: 1 }], true)).order_id
      await db.asUser(t.dm)
      const row = (await t.orders(null)).find((o) => o.id === order)!
      await t.respond(order, 'counter', [{ line_id: row.lines[0]!.id, price: 40 }])
      await db.asUser(t.ilse)
      return order
    }
    const answer = async (order: string, accept: boolean) =>
      db.scalar<Order>(`select ${s}.answer_counter_offer($1,$2,$3,$4) result`, [
        t.c,
        order,
        accept,
        randomUUID(),
      ])
    expect(await answer(await ask(), false)).toMatchObject({ status: 'cancelled' })
    await db.asUser(t.ilse)
    const dropped = (await t.sell([{ definition_id: t.bow, quantity: 1 }], true)).order_id
    await db.db.query(`select ${s}.cancel_order($1,$2)`, [t.c, dropped])
    const refused = (await t.sell([{ definition_id: t.bow, quantity: 1 }], true)).order_id
    await db.asUser(t.dm)
    await t.respond(refused, 'reject')
    expect([(await db.rpc.get(s, t.c)).gold, await t.units()]).toEqual([0, 3])
    expect(await answer(await ask(), true)).toMatchObject({
      status: 'completed',
      total: 40,
      gold: 0,
    })
    expect([(await db.rpc.get(s, t.c)).gold, await t.units(), await db.purse(s, t.Ilse)]).toEqual([
      40, 2, 0,
    ])
  })

  it('takes the gold of an undone sale back from the stash, or changes nothing when it is spent', async () => {
    const t = await scene('auto')
    await db.asUser(t.ilse)
    const sold = await t.sell([{ definition_id: t.bow, quantity: 2 }], true)
    await db.rpc.gold(s, t.c, t.Ilse, -30)
    const before = await db.picture(s, t.c)
    await db.asUser(t.ilse)
    await expect(t.revert(sold.order_id)).rejects.toThrow('Forbidden')
    await db.asUser(t.dm)
    await expect(t.revert(sold.order_id)).rejects.toThrow('Insufficient gold')
    expect(await db.picture(s, t.c)).toBe(before)
    await db.asUser(t.ilse)
    await db.rpc.gold(s, t.c, t.Ilse, 5)
    await db.asUser(t.dm)
    await db.rpc.gold(s, t.c, null, 30)
    expect(await t.revert(sold.order_id)).toMatchObject({ status: 'reverted', refunded: 50 })
    const seen = await db.rpc.get(s, t.c)
    expect(seen.gold).toBe(5)
    expect(seen.gold_moves[0]).toMatchObject({
      kind: 'sold_back',
      gold: -50,
      who: { name: 'Ilse' },
      item: { name: 'Longbow' },
      quantity: 2,
    })
    expect([await t.units(), await db.purse(s, t.Ilse)]).toEqual([3, 25])
    // A sale paid to the seller still comes back from the seller.
    await db.asUser(t.ilse)
    const own = await t.sell([{ definition_id: t.bow, quantity: 1 }], false)
    await db.asUser(t.dm)
    await t.revert(own.order_id)
    expect([(await db.rpc.get(s, t.c)).gold, await db.purse(s, t.Ilse)]).toEqual([5, 25])
  })
})
