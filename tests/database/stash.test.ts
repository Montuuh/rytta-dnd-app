import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Stash, StashMove } from '../../src/shared/api/stash-functions.ts'
import {
  files,
  json,
  openStash,
  person,
  priv,
  schemas,
  sqlOf,
  type Order,
  type Row,
  type Schema,
  type Stack,
  type StashDb,
} from './stash-fixture.ts'

// RYT-265: who may touch the stash, and that nothing is created or lost on the way.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 240000)
afterAll(() => db.db.close())

const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown
const picturePath = (s: Schema, c: string, folder: string = randomUUID()) =>
  `${s}/${c}/${folder}/${randomUUID()}.webp`
const kinds = (stash: Stash) => stash.moves.map((m) => m.kind)
const lot = (stash: Stash, name: string) => stash.lots.find((l) => l.definition.name === name)!

describe.each(schemas)('%s stash', (s) => {
  /** Koka's table with a potion, a rope and a stash that already has something. */
  async function scene() {
    const t = await db.table(s)
    await db.asUser(t.dm)
    const potion = await db.define(s, t.c, { name: 'Potion', category: 'consumable', value_gp: 50 })
    const rope = await db.define(s, t.c, { name: 'Rope', value_gp: 1 })
    return { ...t, potion, rope, ...t.characters } as typeof t & {
      potion: string
      rope: string
      Bruna: string
      Sael: string
      Ilse: string
    }
  }

  it('lets every member read it and gives nothing to anybody else', async () => {
    const t = await scene()
    const other = await scene()
    await db.named(s, t.dm, `koka_${s}`)
    await db.stack(s, t.c, t.Bruna, t.potion, 3)
    const held = (await db.satchel(s, t.Bruna))[0]!
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: held.id, quantity: 2 }])
    const lotId = left.stash.lots[0]!.id
    const lines = [{ lot_id: lotId, quantity: 1 }]
    await db.absent(s, t, t.Sael, true)
    const everything: [string, unknown[]][] = [
      ['get_stash($1)', [t.c]],
      ["list_stash_moves($1,'things',null,10)", [t.c]],
      [
        'leave_in_stash($1,$2,$3,$4)',
        [t.c, t.Bruna, json([{ item_id: held.id, quantity: 1 }]), randomUUID()],
      ],
      ['take_from_stash($1,$2,$3,$4)', [t.c, t.Bruna, json(lines), randomUUID()]],
      ['return_to_stash($1,$2,$3,$4)', [t.c, randomUUID(), t.Bruna, randomUUID()]],
      ['change_stash_gold($1,$2,1,$3)', [t.c, t.Bruna, randomUUID()]],
      ['share_stash_gold($1,$2,0,$3)', [t.c, [t.Bruna], randomUUID()]],
      ['remove_from_stash($1,$2,$3)', [t.c, json(lines), randomUUID()]],
      ['stash_all_of($1,$2,$3)', [t.c, t.Bruna, randomUUID()]],
    ]
    const before = await db.picture(s, t.c)
    await db.asRole('anon')
    for (const [call, args] of everything)
      await expect(db.db.query(`select ${s}.${call}`, args)).rejects.toThrow(/permission denied/)
    const removed = await db.user('removed')
    await db.join(s, t.c, t.dm, removed)
    await db.role(s, t.c, t.dm, removed, null)
    const admin = await db.user('admin')
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    for (const who of [t.outsider, removed, other.dm, other.bruna, admin]) {
      await db.asUser(who)
      for (const [call, args] of everything) {
        await expect(db.db.query(`select ${s}.${call}`, args)).rejects.toThrow('Forbidden')
        // A campaign that does not exist answers the same.
        await expect(
          db.db.query(`select ${s}.${call}`, [randomUUID(), ...args.slice(1)]),
        ).rejects.toThrow('Forbidden')
      }
      expect(
        (await db.db.query(`select * from ${s}.stash_signals where campaign_id = $1`, [t.c])).rows,
      ).toEqual([])
    }
    // A Player: the two reads, but nothing of the DM.
    await db.asUser(t.bruna)
    for (const [call, args] of everything.slice(-2))
      await expect(db.db.query(`select ${s}.${call}`, args)).rejects.toThrow('Forbidden')
    expect((await db.rpc.get(s, t.c)).lots).toHaveLength(1)
    // An AI app of a member reads and does not write.
    for (const who of [t.bruna, t.dm]) {
      await db.asUser(who, { client_id: randomUUID() })
      expect((await db.rpc.get(s, t.c)).lots).toHaveLength(1)
      expect((await db.rpc.moves(s, t.c, 'things')).moves).toHaveLength(1)
      for (const [call, args] of everything.slice(2))
        await expect(db.db.query(`select ${s}.${call}`, args)).rejects.toThrow('Forbidden')
      expect((await db.db.query(`select * from ${s}.stash_signals`)).rows).toEqual([])
    }
    // Absent, or without a character: they read, and nothing else.
    const lonely = await db.user('lonely')
    await db.join(s, t.c, t.dm, lonely)
    for (const [who, character] of [
      [t.sael, t.Sael],
      [lonely, null],
    ] as const) {
      await db.asUser(who)
      expect((await db.rpc.get(s, t.c)).lots).toHaveLength(1)
      await expect(db.rpc.take(s, t.c, character, lines)).rejects.toThrow('Character unavailable')
      await expect(
        db.rpc.leave(s, t.c, character, [{ item_id: held.id, quantity: 1 }]),
      ).rejects.toThrow('Character unavailable')
      await expect(db.rpc.gold(s, t.c, character, 1)).rejects.toThrow('Character unavailable')
      await expect(db.rpc.giveBack(s, t.c, randomUUID(), character)).rejects.toThrow(
        'Character unavailable',
      )
      await expect(db.rpc.share(s, t.c, [t.Bruna], 0)).rejects.toThrow('Forbidden')
    }
    // A Player never acts for another one, for one of another campaign, or for nobody.
    await db.asUser(t.bruna)
    for (const character of [t.Ilse, other.Bruna, null, randomUUID()]) {
      await expect(db.rpc.take(s, t.c, character, lines)).rejects.toThrow('Character unavailable')
      await expect(db.rpc.gold(s, t.c, character, 1)).rejects.toThrow('Character unavailable')
    }
    expect(await db.picture(s, t.c)).toBe(before)
    // An administrator with access is a DM; the table reads no username for them.
    await db.asUser(admin)
    await db.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    const asDm = await db.rpc.take(s, t.c, t.Sael, lines)
    expect(asDm.stash.dm).toBe(true)
    expect(asDm.stash.moves[0]).toMatchObject({ kind: 'took', by_dm: null, who: { name: 'Sael' } })
    // Nobody touches the tables; a member reads the signal of their campaign alone.
    for (const who of [t.bruna, t.dm]) {
      await db.asUser(who)
      for (const table of ['stashes', 'stash_lots', 'stash_moves'])
        await expect(db.db.query(`select * from ${priv(s)}.${table}`)).rejects.toThrow(
          /permission denied/,
        )
      const signal = await db.db.query<Row>(`select * from ${s}.stash_signals`)
      expect(signal.rows).toEqual([
        { campaign_id: t.c, revision: expect.any(Number), updated_at: expect.any(Date) },
      ])
      await expect(db.db.query(`update ${s}.stash_signals set revision = 0`)).rejects.toThrow(
        /permission denied/,
      )
      await expect(
        db.db.query(`select ${priv(s)}.lot_add($1,$2,'dm',null,null,'',1)`, [t.c, t.potion]),
      ).rejects.toThrow(/permission denied/)
      await expect(
        db.db.query(`select ${priv(s)}.stash_gold($1,5,'gold_in',$2,null,null,true)`, [
          t.c,
          randomUUID(),
        ]),
      ).rejects.toThrow(/permission denied/)
    }
  })

  it('tells a Player neither the value nor whose account anything is', async () => {
    const t = await scene()
    await db.named(s, t.bruna, `bruna_${s}`)
    await db.named(s, t.dm, `koka2_${s}`)
    await db.asUser(t.dm)
    const pool = await db.scalar(`select ${s}.create_character($1,'Tomas') result`, [t.c])
    await db.rpc.loot(
      s,
      t.c,
      [{ stash: true, definition_id: t.potion, quantity: 3, revision: 0 }],
      { stash: 12.5 },
    )
    await db.absent(s, t, t.Sael, true)
    await db.asUser(t.bruna)
    const text = json([
      await db.rpc.get(s, t.c),
      await db.rpc.moves(s, t.c, 'things'),
      await db.rpc.moves(s, t.c, 'gold'),
    ])
    for (const secret of [
      t.dm,
      t.bruna,
      t.sael,
      t.ilse,
      '@example.com',
      'user_id',
      '"value_gp":50',
    ])
      expect(text).not.toContain(secret)
    const seen = await db.rpc.get(s, t.c)
    expect(seen).toEqual({
      revision: 2,
      gold: 12.5,
      dm: false,
      me: { character_id: t.Bruna, name: 'Bruna', gold: 0, here: true },
      people: [
        { character_id: t.Bruna, name: 'Bruna', class_key: null, here: true, me: true },
        { character_id: t.Ilse, name: 'Ilse', class_key: null, here: true, me: false },
        { character_id: t.Sael, name: 'Sael', class_key: null, here: false, me: false },
      ],
      lots: [
        {
          id: uuid,
          quantity: 3,
          source: 'dm',
          custom_name: null,
          image_path: null,
          notes: '',
          created_at: expect.any(String),
          definition: {
            id: t.potion,
            campaign_id: t.c,
            name: 'Potion',
            category: 'consumable',
            icon: 'package',
            rarity: 'common',
            weight_tenths: 0,
            weight_lb: 0,
            value_gp: null,
            description: '',
            translations: null,
            slot_kind: 'none',
            properties: {},
            origin: 'dm',
            basic_key: null,
            is_template: false,
            archived: false,
            created_by: null,
            revision: 0,
            image_path: null,
          },
        },
      ],
      moves: [
        {
          group_id: uuid,
          kind: 'loot',
          at: expect.any(String),
          who: null,
          by_dm: `koka2_${s}`,
          item: {
            definition_id: t.potion,
            name: 'Potion',
            translations: null,
            icon: 'package',
            category: 'consumable',
            basic_key: null,
            image_path: null,
            custom_name: null,
          },
          quantity: 3,
          gold: null,
          people: null,
          returnable: 0,
        },
      ],
      more_moves: false,
      gold_moves: [
        expect.objectContaining({
          kind: 'gold_loot',
          gold: 12.5,
          who: null,
          item: null,
          quantity: null,
        }),
      ],
      more_gold: false,
    })
    await db.asUser(t.sael)
    expect((await db.rpc.get(s, t.c)).me).toEqual({
      character_id: t.Sael,
      name: 'Sael',
      gold: 0,
      here: false,
    })
    await db.asUser(t.dm)
    const all = await db.rpc.get(s, t.c)
    expect(all).toMatchObject({ dm: true, me: null })
    expect(all.lots[0]!.definition).toMatchObject({ value_gp: 50, created_by: t.dm })
    expect(all.people.map((p) => [p.name, p.here, p.user_id])).toEqual([
      ['Bruna', true, t.bruna],
      ['Ilse', true, t.ilse],
      ['Sael', false, t.sael],
      ['Tomas', false, null],
    ])
    expect(person(all, pool)!.me).toBe(false)
  })

  it('carries name, picture, note and source to another satchel and back', async () => {
    const t = await scene()
    const image = picturePath(s, t.c)
    const item = await db.stack(s, t.c, t.Bruna, t.rope, 2, {
      source: 'player',
      custom_name: 'Old Faithful',
      image_path: image,
      notes: 'Frayed at one end',
    })
    await db.stack(s, t.c, t.Ilse, t.rope, 4, { source: 'player' })
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 2 }])
    expect(left).toMatchObject({ group_id: uuid, quantity: 2 })
    expect(left.stash.lots[0]).toMatchObject({
      quantity: 2,
      source: 'player',
      custom_name: 'Old Faithful',
      image_path: image,
      notes: 'Frayed at one end',
    })
    await db.asUser(t.ilse)
    const took = await db.rpc.take(s, t.c, t.Ilse, [
      { lot_id: left.stash.lots[0]!.id, quantity: 1 },
    ])
    expect(took.stash.moves[0]).toMatchObject({
      kind: 'took',
      who: { name: 'Ilse', me: true },
      by_dm: false,
      item: { name: 'Rope', custom_name: 'Old Faithful', image_path: image },
      quantity: 1,
      returnable: 1,
    })
    // Her plain rope is another thing.
    expect(
      (await db.satchel(s, t.Ilse)).map((i) => [
        i.quantity,
        i.custom_name,
        i.image_path,
        i.notes,
        i.source,
      ]),
    ).toEqual([
      [4, null, null, '', 'player'],
      [1, 'Old Faithful', image, 'Frayed at one end', 'player'],
    ])
    const ledger = await db.system<Row>(
      `select kind, quantity_delta, after_value ->> 'stash' stash from ${s}.inventory_events
        where character_id = $1 order by created_at desc limit 1`,
      [t.Ilse],
    )
    expect(ledger).toEqual([{ kind: 'trade_in', quantity_delta: 1, stash: took.group_id }])
    await db.asUser(t.ilse)
    const back = await db.rpc.giveBack(s, t.c, took.group_id, t.Ilse)
    expect(back.quantity).toBe(1)
    expect(back.stash.lots).toHaveLength(1)
    expect(back.stash.lots[0]).toMatchObject({
      quantity: 2,
      custom_name: 'Old Faithful',
      image_path: image,
    })
    expect(kinds(back.stash)).toEqual(['returned', 'took', 'left'])
    expect(back.stash.moves[1]!.returnable).toBe(0)
    await expect(db.rpc.giveBack(s, t.c, took.group_id, t.Ilse)).rejects.toThrow(
      'Nothing to return',
    )
  })

  it('never joins two things that differ in one of the five, in the stash or in a satchel', async () => {
    const t = await scene()
    const base = {
      source: 'dm',
      custom_name: 'Blue',
      image_path: picturePath(s, t.c),
      notes: 'cold',
    }
    const variants: [string, Partial<Stack>][] = [
      [t.potion, base],
      [t.rope, base],
      [t.potion, { ...base, source: 'shop' }],
      [t.potion, { ...base, custom_name: null }],
      [t.potion, { ...base, image_path: picturePath(s, t.c) }],
      [t.potion, { ...base, notes: '' }],
    ]
    for (const [definition, over] of variants) await db.stack(s, t.c, t.Bruna, definition, 1, over)
    const twin = await db.stack(s, t.c, t.Ilse, t.potion, 5, base)
    const items = (await db.satchel(s, t.Bruna)).map((i) => ({ item_id: i.id, quantity: 1 }))
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, items)
    expect(left.stash.lots).toHaveLength(6)
    await db.asUser(t.ilse)
    const joined = await db.rpc.leave(s, t.c, t.Ilse, [{ item_id: twin, quantity: 5 }])
    expect(joined.stash.lots.map((l) => l.quantity).sort()).toEqual([1, 1, 1, 1, 1, 6])
    const took = await db.rpc.take(
      s,
      t.c,
      t.Ilse,
      joined.stash.lots.map((l) => ({ lot_id: l.id, quantity: l.quantity })),
    )
    expect(took.stash.lots).toEqual([])
    const held = await db.satchel(s, t.Ilse)
    expect(held.map((i) => i.quantity).sort()).toEqual([1, 1, 1, 1, 1, 6])
    // The empty twin is filled again instead of leaving a second one behind.
    expect(held.find((i) => i.quantity === 6)!.id).toBe(twin)
  })

  it('gives the last one to one person, and one request happens once', async () => {
    const t = await scene()
    const item = await db.stack(s, t.c, t.Bruna, t.potion, 1)
    const key = randomUUID()
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }], key)
    const lotId = left.stash.lots[0]!.id
    await db.asUser(t.ilse)
    await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lotId, quantity: 1 }])
    const before = await db.picture(s, t.c)
    await db.asUser(t.bruna)
    await expect(db.rpc.take(s, t.c, t.Bruna, [{ lot_id: lotId, quantity: 1 }])).rejects.toThrow(
      'Insufficient quantity',
    )
    // The same leaving again answers what moved then and the stash of now.
    const again = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }], key)
    expect(again).toMatchObject({ group_id: key, quantity: 1, stash: { lots: [] } })
    // Another payload, another function or another account under that id.
    await expect(
      db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 2 }], key),
    ).rejects.toThrow('Request mismatch')
    await expect(db.rpc.gold(s, t.c, t.Bruna, 1, key)).rejects.toThrow('Request mismatch')
    await db.asUser(t.ilse)
    await expect(
      db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }], key),
    ).rejects.toThrow('Request mismatch')
    // An id already used by an award of gold.
    const paid = await db.award(s, t, t.Bruna, 5)
    await db.asUser(t.bruna)
    await expect(db.rpc.gold(s, t.c, t.Bruna, 1, paid)).rejects.toThrow('Request mismatch')
    await expect(db.rpc.gold(s, t.c, t.Bruna, 6)).rejects.toThrow('Insufficient gold')
    await expect(
      db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }], null),
    ).rejects.toThrow('Invalid request')
    await db.system(`delete from ${s}.gold_movements where group_id = $1`, [paid])
    await db.db.exec(`alter table ${s}.character_resources disable trigger user`)
    await db.system(
      `update ${s}.character_resources set gold = 0, revision = 0 where character_id = $1`,
      [t.Bruna],
    )
    await db.db.exec(`alter table ${s}.character_resources enable trigger user`)
    expect(await db.picture(s, t.c)).toBe(before)
  })

  it('refuses lines it cannot read, foreign ids, worn things and more than there is, whole', async () => {
    const t = await scene()
    const other = await scene()
    const sword = await (async () => {
      await db.asUser(t.dm)
      return db.define(s, t.c, { name: 'Sword', category: 'weapon', slot_kind: 'one_hand' })
    })()
    const item = await db.stack(s, t.c, t.Bruna, t.potion, 3)
    const worn = await db.stack(s, t.c, t.Bruna, sword, 1, { equipped_slot: 'main_hand' })
    const ilses = await db.stack(s, t.c, t.Ilse, t.potion, 3)
    const foreign = await db.stack(s, other.c, other.Bruna, other.potion, 3)
    await db.asUser(other.bruna)
    const foreignLot = (
      await db.rpc.leave(s, other.c, other.Bruna, [{ item_id: foreign, quantity: 2 }])
    ).stash.lots[0]!.id
    await db.asUser(t.bruna)
    const mine = (await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }])).stash
      .lots[0]!.id
    const before = await db.picture(s, t.c)
    await db.asUser(t.bruna)
    const ok = { item_id: item, quantity: 1 }
    for (const [lines, message] of [
      [null, 'Invalid request'],
      [{}, 'Invalid request'],
      [[], 'Invalid request'],
      [[1], 'Invalid request'],
      [
        Array.from({ length: 21 }, () => ({ item_id: randomUUID(), quantity: 1 })),
        'Invalid request',
      ],
      [[ok, ok], 'Invalid request'],
      [[{ ...ok, quantity: 0 }], 'Invalid request'],
      [[{ ...ok, quantity: -1 }], 'Invalid request'],
      [[{ ...ok, quantity: 1.5 }], 'Invalid request'],
      [[{ ...ok, quantity: '1' }], 'Invalid request'],
      [[{ ...ok, quantity: 100001 }], 'Invalid request'],
      [[{ ...ok, source: 'dm' }], 'Invalid request'],
      [[{ lot_id: mine, quantity: 1 }], 'Invalid request'],
      [[ok, { item_id: ilses, quantity: 1 }], 'Item unavailable'],
      [[ok, { item_id: foreign, quantity: 1 }], 'Item unavailable'],
      [[ok, { item_id: worn, quantity: 1 }], 'Item equipped'],
      [[{ ...ok, quantity: 3 }], 'Insufficient quantity'],
    ] as const)
      await expect(db.rpc.leave(s, t.c, t.Bruna, lines)).rejects.toThrow(message)
    for (const [lines, message] of [
      [
        [
          { lot_id: mine, quantity: 1 },
          { lot_id: foreignLot, quantity: 1 },
        ],
        'Item unavailable',
      ],
      [[{ lot_id: item, quantity: 1 }], 'Item unavailable'],
      [[{ lot_id: mine, quantity: 2 }], 'Insufficient quantity'],
    ] as const) {
      await expect(db.rpc.take(s, t.c, t.Bruna, lines)).rejects.toThrow(message)
      await db.asUser(t.dm)
      await expect(db.rpc.remove(s, t.c, lines)).rejects.toThrow(message)
      await db.asUser(t.bruna)
    }
    for (const amount of [0, null, 0.001, 100000001])
      await expect(db.rpc.gold(s, t.c, t.Bruna, amount)).rejects.toThrow('Invalid request')
    await expect(db.rpc.gold(s, t.c, t.Bruna, -1)).rejects.toThrow('Insufficient gold')
    expect(await db.picture(s, t.c)).toBe(before)
    await db.system(
      `update ${priv(s)}.quota_limits set max_count = 1 where quota = 'stash_lots_per_campaign'`,
    )
    await db.asUser(t.bruna)
    // Full: another thing does not fit, more of the same does.
    await db.rpc.leave(s, t.c, t.Bruna, [ok])
    await db.stack(s, t.c, t.Bruna, t.rope, 1)
    const rope = (await db.satchel(s, t.Bruna)).find((i) => i.definition_id === t.rope)!.id
    await db.asUser(t.bruna)
    await expect(db.rpc.leave(s, t.c, t.Bruna, [{ item_id: rope, quantity: 1 }])).rejects.toThrow(
      'Stash full',
    )
    await db.system(
      `update ${priv(s)}.quota_limits set max_count = 300 where quota = 'stash_lots_per_campaign'`,
    )
  })

  it('counts what can be given back by what is still loose', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: t.potion, quantity: 20, revision: 0 }])
    await db.asUser(t.bruna)
    const lotId = lot(await db.rpc.get(s, t.c), 'Potion').id
    const take = async (n: number) =>
      (await db.rpc.take(s, t.c, t.Bruna, [{ lot_id: lotId, quantity: n }])).group_id
    const drink = async (n: number) => {
      const stack = (await db.satchel(s, t.Bruna)).find((i) => i.equipped_slot === null)!
      await db.asUser(t.bruna)
      await db.db.query(`select ${s}.use_item($1,$2,$3,$4,$5)`, [
        t.c,
        stack.id,
        stack.revision,
        n,
        randomUUID(),
      ])
    }
    const can = async (group: string) =>
      (await db.rpc.get(s, t.c)).moves.find((m: StashMove) => m.group_id === group)!.returnable
    // Three of her own; takes 2 and drinks 2: units are alike, 2 can still go back.
    await db.stack(s, t.c, t.Bruna, t.potion, 3)
    await db.asUser(t.bruna)
    const first = await take(2)
    await drink(2)
    expect(await can(first)).toBe(2)
    await drink(2)
    expect(await can(first)).toBe(1)
    expect((await db.rpc.giveBack(s, t.c, first, t.Bruna)).quantity).toBe(1)
    expect(await can(first)).toBe(0)
    // Two takings over the same units: together no more than there are.
    const [a, b] = [await take(2), await take(3)]
    await drink(3)
    expect([await can(a), await can(b)]).toEqual([2, 2])
    expect((await db.rpc.giveBack(s, t.c, b, t.Bruna)).quantity).toBe(2)
    expect([await can(a), await can(b)]).toEqual([0, 0])
    await expect(db.rpc.giveBack(s, t.c, a, t.Bruna)).rejects.toThrow('Nothing to return')
    // Renamed since: it is another thing now.
    const renamed = await take(1)
    await db.system(
      `update ${s}.inventory_items set custom_name = 'Mine' where character_id = $1 and quantity > 0`,
      [t.Bruna],
    )
    await db.asUser(t.bruna)
    expect(await can(renamed)).toBe(0)
    // Somebody else's taking is nobody else's to give back; for the DM it is.
    const third = await take(1)
    await db.asUser(t.ilse)
    expect(await can(third)).toBe(0)
    await expect(db.rpc.giveBack(s, t.c, third, t.Ilse)).rejects.toThrow('Nothing to return')
    await db.asUser(t.dm)
    expect(await can(third)).toBe(0)
    expect((await db.rpc.giveBack(s, t.c, third, t.Bruna)).quantity).toBe(1)
    // Worn since.
    const ring = await db.define(s, t.c, { name: 'Ring', category: 'treasure', slot_kind: 'ring' })
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: ring, quantity: 1, revision: 0 }])
    await db.asUser(t.bruna)
    const ringLot = lot(await db.rpc.get(s, t.c), 'Ring').id
    const worn = (await db.rpc.take(s, t.c, t.Bruna, [{ lot_id: ringLot, quantity: 1 }])).group_id
    const stack = (await db.satchel(s, t.Bruna)).find((i) => i.definition_id === ring)!
    await db.asUser(t.bruna)
    await db.db.query(`select ${s}.equip_item($1,$2,$3,'ring_1',$4)`, [
      t.c,
      stack.id,
      stack.revision,
      randomUUID(),
    ])
    expect(await can(worn)).toBe(0)
  })

  it('gives for somebody else as the DM, with news for who receives it', async () => {
    const t = await scene()
    await db.open()
    await db.absent(s, t, t.Sael, true)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: t.potion, quantity: 4, revision: 0 }])
    const lotId = (await db.rpc.get(s, t.c)).lots[0]!.id
    const given = await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lotId, quantity: 1 }])
    expect(given.stash.moves[0]).toMatchObject({
      kind: 'took',
      by_dm: null,
      who: { name: 'Ilse', me: false },
    })
    await db.rpc.take(s, t.c, t.Sael, [{ lot_id: lotId, quantity: 2 }])
    expect((await db.satchel(s, t.Sael))[0]).toMatchObject({ quantity: 2, source: 'dm' })
    const news = await db.system<Row>(
      `select n.kind, n.payload from ${priv(s)}.player_news n
        where n.campaign_id = $1 and n.user_id = $2 and n.kind = 'item_received'`,
      [t.c, t.ilse],
    )
    expect(news).toEqual([
      {
        kind: 'item_received',
        payload: {
          items: [
            { event_id: uuid, item_id: uuid, definition_id: t.potion, name: 'Potion', quantity: 1 },
          ],
        },
      },
    ])
    // Ilse can give it back herself. Her own taking is no news.
    await db.asUser(t.ilse)
    expect(
      (await db.rpc.get(s, t.c)).moves.find((m) => m.group_id === given.group_id)!.returnable,
    ).toBe(1)
    await db.rpc.giveBack(s, t.c, given.group_id, t.Ilse)
    await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lotId, quantity: 1 }])
    expect(
      await db.value(
        `select count(*)::int result from ${priv(s)}.player_news where campaign_id = $1 and kind = 'item_received' and user_id = $2`,
        [t.c, t.ilse],
      ),
    ).toBe(1)
    await db.asUser(t.dm)
    const gone = await db.rpc.remove(s, t.c, [{ lot_id: lotId, quantity: 1 }])
    expect(gone).toMatchObject({
      quantity: 1,
      stash: { lots: [], moves: [{ kind: 'removed', who: null }, {}, {}, {}, {}, {}] },
    })
    // An archived character receives nothing.
    const pool = await db.scalar(`select ${s}.create_character($1,'Tomas') result`, [t.c])
    await db.db.query(`select ${s}.archive_character($1,$2)`, [t.c, pool])
    await expect(db.rpc.gold(s, t.c, pool, -1)).rejects.toThrow('Character unavailable')
  })

  it('moves gold between purses with both journals, and shares whole gold between who has come', async () => {
    const t = await scene()
    await db.open()
    await db.award(s, t, t.Bruna, 100)
    await db.asUser(t.bruna)
    expect(await db.rpc.gold(s, t.c, t.Bruna, 46.5)).toMatchObject({
      gold: 46.5,
      stash: { gold: 46.5, me: { gold: 53.5 } },
    })
    await db.asUser(t.dm)
    await db.rpc.gold(s, t.c, null, 100)
    await db.asUser(t.bruna)
    const out = await db.rpc.gold(s, t.c, t.Bruna, -0.5)
    expect(out.stash.gold_moves.map((m) => [m.kind, m.gold, m.who?.name ?? null, m.by_dm])).toEqual(
      [
        ['gold_out', -0.5, 'Bruna', false],
        ['gold_in', 100, null, null],
        ['gold_in', 46.5, 'Bruna', false],
      ],
    )
    await db.asUser(t.dm)
    const pool = await db.scalar(`select ${s}.create_character($1,'Tomas') result`, [t.c])
    const other = await scene()
    await db.absent(s, t, t.Sael, true)
    const before = await db.picture(s, t.c)
    for (const [people, seen, message] of [
      [[], 146, 'Invalid request'],
      [null, 146, 'Invalid request'],
      [[t.Bruna], null, 'Invalid request'],
      [[t.Bruna, t.Bruna], 146, 'Invalid request'],
      [[t.Bruna, t.Sael], 146, 'Character unavailable'],
      [[t.Bruna, pool], 146, 'Character unavailable'],
      [[t.Bruna, other.Bruna], 146, 'Character unavailable'],
      [[t.Bruna], 145, 'Stale revision'],
    ] as const)
      for (const who of [t.bruna, t.dm]) {
        await db.asUser(who)
        await expect(db.rpc.share(s, t.c, people as string[] | null, seen)).rejects.toThrow(message)
      }
    expect(await db.picture(s, t.c)).toBe(before)
    await db.absent(s, t, t.Sael, false)
    await db.asUser(t.bruna)
    const key = randomUUID()
    const shared = await db.rpc.share(s, t.c, [t.Bruna, t.Sael, t.Ilse], 146, key)
    expect(shared).toMatchObject({ gold: 144, stash: { gold: 2 } })
    expect(shared.stash.gold_moves[0]).toMatchObject({
      kind: 'shared',
      gold: -144,
      people: 3,
      who: { name: 'Bruna' },
    })
    expect([
      await db.purse(s, t.Bruna),
      await db.purse(s, t.Sael),
      await db.purse(s, t.Ilse),
    ]).toEqual([102, 48, 48])
    await db.asUser(t.bruna)
    // Pressed twice, and pressed by somebody else who still saw 146.
    expect(await db.rpc.share(s, t.c, [t.Bruna, t.Sael, t.Ilse], 146, key)).toMatchObject({
      gold: 144,
      stash: { gold: 2 },
    })
    await db.asUser(t.ilse)
    await expect(db.rpc.share(s, t.c, [t.Ilse], 146)).rejects.toThrow('Stale revision')
    await expect(db.rpc.share(s, t.c, [t.Bruna, t.Sael, t.Ilse], 2)).rejects.toThrow(
      'Insufficient gold',
    )
    expect(await db.rpc.share(s, t.c, [t.Ilse, t.Sael], 2)).toMatchObject({
      gold: 2,
      stash: { gold: 0 },
    })
    const news = await db.system<Row>(
      `select user_id, payload ->> 'movement' movement, (payload ->> 'delta')::float8 delta from ${priv(s)}.player_news
        where campaign_id = $1 and payload ->> 'group_id' = $2 order by user_id`,
      [t.c, key],
    )
    expect(news).toEqual(
      [t.sael, t.ilse].sort().map((user_id) => ({ user_id, movement: 'stash_share', delta: 48 })),
    )
    // The DM's journal: 'stash' for whoever asks for it, 'manual' for the web of before; and no undo.
    await db.asUser(t.dm)
    const journal = async (extra: string) =>
      (
        await db.scalar<{ movements: Row[] }>(
          `select ${s}.list_gold_movements($1,$2,null,50${extra}) result`,
          [t.c, t.Sael],
        )
      ).movements.map((m) => m.kind)
    expect(await journal('')).toEqual(['manual', 'manual'])
    expect(await journal(',true')).toEqual(['manual', 'manual'])
    expect(await journal(',true,true')).toEqual(['stash', 'stash'])
    await expect(
      db.db.query(`select ${s}.undo_gold($1,$2,$3)`, [t.c, key, randomUUID()]),
    ).rejects.toThrow('Invalid state')
  })

  it('refuses at commit a change of the gold without its move', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.gold(s, t.c, null, 10)
    await expect(
      db.system(
        `update ${priv(s)}.stashes set gold = gold + 1, revision = revision + 1 where campaign_id = $1`,
        [t.c],
      ),
    ).rejects.toThrow('Stash gold change without move')
    await db.asUser(t.dm)
    expect((await db.rpc.get(s, t.c)).gold).toBe(10)
  })

  it('passes on everything of somebody who is gone, and of nobody in play', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const shield = await db.define(s, t.c, {
      name: 'Shield',
      category: 'shield',
      slot_kind: 'shield',
      properties: { acBonus: 2 },
    })
    await db.system(
      `update ${s}.character_sheets set build = build || '{"baseAbilities":{"str":10,"dex":10,"con":10,"int":10,"wis":10,"cha":10}}' where character_id = $1`,
      [t.Bruna],
    )
    await db.award(s, t, t.Bruna, 34)
    await db.stack(s, t.c, t.Bruna, t.potion, 3)
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.grant_item($1,$2,$3,1,$4)`, [t.c, t.Bruna, shield, randomUUID()])
    const held = (await db.satchel(s, t.Bruna)).find((i) => i.definition_id === shield)!
    await db.asUser(t.bruna)
    await db.db.query(`select ${s}.equip_item($1,$2,$3,'off_hand',$4)`, [
      t.c,
      held.id,
      held.revision,
      randomUUID(),
    ])
    const ac = () =>
      db.value<number>(
        `select armor_class result from ${s}.character_sheets where character_id = $1`,
        [t.Bruna],
      )
    expect(await ac()).toBe(12)
    await db.asUser(t.dm)
    await expect(db.rpc.allOf(s, t.c, t.Bruna)).rejects.toThrow('Character in play')
    await db.absent(s, t, t.Bruna, true)
    await expect(db.rpc.allOf(s, t.c, t.Bruna)).rejects.toThrow('Character in play')
    await expect(db.rpc.allOf(s, t.c, randomUUID())).rejects.toThrow('Character unavailable')
    await db.role(s, t.c, t.dm, t.bruna, null)
    await db.system(`update ${s}.characters set user_id = null where id = $1`, [t.Bruna])
    await db.asUser(t.dm)
    const all = await db.rpc.allOf(s, t.c, t.Bruna)
    expect(all).toMatchObject({ quantity: 4, gold: 34, stash: { gold: 34 } })
    expect(all.stash.lots.map((l) => [l.definition.name, l.quantity]).sort()).toEqual([
      ['Potion', 3],
      ['Shield', 1],
    ])
    expect(kinds(all.stash)).toEqual(['left', 'left'])
    expect([(await db.satchel(s, t.Bruna)).length, await db.purse(s, t.Bruna), await ac()]).toEqual(
      [0, 0, 10],
    )
    await db.asUser(t.dm)
    await expect(db.rpc.allOf(s, t.c, t.Bruna)).rejects.toThrow('Item unavailable')
    // An archived one, also with a Player.
    const spare = await db.own(s, t.c, t.ilse, 'Spare')
    await db.stack(s, t.c, spare, t.rope, 2)
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.archive_character($1,$2)`, [t.c, spare])
    expect(await db.rpc.allOf(s, t.c, spare)).toMatchObject({ quantity: 2, gold: 0 })
  })

  it('keeps the file of a picture that something in the stash or another satchel uses', async () => {
    const t = await scene()
    const item = await db.stack(s, t.c, t.Bruna, t.rope, 1)
    const image = picturePath(s, t.c, item)
    const fresh = picturePath(s, t.c, item)
    await db.system(`update ${s}.inventory_items set image_path = $2 where id = $1`, [item, image])
    const may = (path: string, writing: boolean) =>
      db.scalar<boolean>('select private.item_image_access($1,$2) result', [path, writing])
    await db.asUser(t.bruna)
    expect([await may(image, true), await may(fresh, true)]).toEqual([false, true])
    await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 1 }])
    await db.system(`update ${s}.inventory_items set image_path = null where id = $1`, [item])
    await db.asUser(t.bruna)
    expect([await may(image, true), await may(image, false), await may(fresh, true)]).toEqual([
      false,
      true,
      true,
    ])
    await db.asUser(t.ilse)
    expect([await may(image, true), await may(image, false)]).toEqual([false, true])
    const lotId = (await db.rpc.get(s, t.c)).lots[0]!.id
    await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lotId, quantity: 1 }])
    await db.asUser(t.bruna)
    expect(await may(image, true)).toBe(false)
    await db.asUser(t.outsider)
    expect([await may(image, true), await may(image, false)]).toEqual([false, false])
    // Nothing names it any more.
    await db.system(`update ${s}.inventory_items set image_path = null where image_path = $1`, [
      image,
    ])
    await db.system(`update ${priv(s)}.stash_lots set image_path = null where image_path = $1`, [
      image,
    ])
    await db.asUser(t.bruna)
    expect(await may(image, true)).toBe(true)
  })

  it('does not double a grant undone after leaving it, nor a starting kit', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const granted = await db.scalar<{ item_id: string; event_id: string }>(
      `select ${s}.grant_item($1,$2,$3,2,$4) result`,
      [t.c, t.Bruna, t.potion, randomUUID()],
    )
    await db.asUser(t.bruna)
    await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: granted.item_id, quantity: 1 }])
    await db.asUser(t.dm)
    await expect(
      db.db.query(`select ${s}.undo_inventory_event($1,$2,$3)`, [
        t.c,
        granted.event_id,
        randomUUID(),
      ]),
    ).rejects.toThrow('Undo conflict')
    const out = await db.system<{ id: string }>(
      `select id from ${s}.inventory_events where campaign_id = $1 and kind = 'trade_out'`,
      [t.c],
    )
    await db.asUser(t.dm)
    await expect(
      db.db.query(`select ${s}.undo_inventory_event($1,$2,$3)`, [t.c, out[0]!.id, randomUUID()]),
    ).rejects.toThrow('Not undoable')
    // A kit of 5 ropes, 2 of them left in the stash: the undo takes 3 and says 2 are gone.
    const kit = randomUUID()
    const rope = await db.stack(s, t.c, t.Ilse, t.rope, 5, { source: 'player' })
    await db.system(
      `insert into ${s}.starting_kits(id, campaign_id, character_id, owner_id, class_key, background_key, choice, items, missing, gold, status, granted_by)
       values ($1,$2,$3,$4,null,null,'{}','[]','[]',0,'granted',$4)`,
      [kit, t.c, t.Ilse, t.ilse],
    )
    await db.system(
      `insert into ${s}.inventory_events(campaign_id, character_id, item_id, kind, quantity_delta, after_value, request_id, kit_id)
       values ($1,$2,$3,'grant',5,$4,$5,$6)`,
      [
        t.c,
        t.Ilse,
        rope,
        json({ quantity: 5, revision: 0, definition_id: t.rope }),
        randomUUID(),
        kit,
      ],
    )
    await db.asUser(t.ilse)
    const left = await db.rpc.leave(s, t.c, t.Ilse, [{ item_id: rope, quantity: 2 }])
    expect(lot(left.stash, 'Rope').source).toBe('player')
    await db.asUser(t.dm)
    const undone = await db.scalar<Row>(`select ${s}.undo_starting_kit($1,$2,$3) result`, [
      t.c,
      t.Ilse,
      randomUUID(),
    ])
    expect(undone).toMatchObject({
      items_back: [{ definition_id: t.rope, qty: 3 }],
      items_gone: [{ definition_id: t.rope, qty: 2 }],
    })
    expect(lot(await db.rpc.get(s, t.c), 'Rope').quantity).toBe(2)
  })

  it('raises the revision and the signal with every write, and with nothing else', async () => {
    const t = await scene()
    await db.award(s, t, t.Bruna, 10)
    const item = await db.stack(s, t.c, t.Bruna, t.potion, 5)
    let last = 0
    const raised = async (who: string, write: () => Promise<{ stash?: Stash }>) => {
      await db.asUser(who)
      await write()
      const seen = await db.rpc.get(s, t.c)
      expect(seen.revision).toBeGreaterThan(last)
      last = seen.revision
      const signal = await db.db.query<{ revision: number }>(
        `select revision::int revision from ${s}.stash_signals where campaign_id = $1`,
        [t.c],
      )
      expect(signal.rows).toEqual([{ revision: last }])
    }
    const lotId = async () => (await db.rpc.get(s, t.c)).lots[0]!.id
    const key = randomUUID()
    const leave = () => db.rpc.leave(s, t.c, t.Bruna, [{ item_id: item, quantity: 4 }], key)
    await raised(t.bruna, leave)
    let taken = ''
    await raised(t.bruna, async () => {
      const took = await db.rpc.take(s, t.c, t.Bruna, [{ lot_id: await lotId(), quantity: 2 }])
      taken = took.group_id
      return took
    })
    await raised(t.bruna, () => db.rpc.giveBack(s, t.c, taken, t.Bruna))
    await raised(t.bruna, () => db.rpc.gold(s, t.c, t.Bruna, 9))
    await raised(t.bruna, () => db.rpc.gold(s, t.c, t.Bruna, -1))
    await raised(t.bruna, () => db.rpc.share(s, t.c, [t.Bruna, t.Ilse], 8))
    await raised(t.dm, async () => db.rpc.remove(s, t.c, [{ lot_id: await lotId(), quantity: 1 }]))
    await raised(t.dm, async () => {
      await db.rpc.loot(s, t.c, [{ stash: true, definition_id: t.rope, quantity: 1, revision: 0 }])
      return {}
    })
    // Repeated or refused: nobody is called to look.
    await db.asUser(t.bruna)
    expect((await leave()).stash.revision).toBe(last)
    await expect(db.rpc.gold(s, t.c, t.Bruna, 1000)).rejects.toThrow('Insufficient gold')
    expect((await db.rpc.get(s, t.c)).revision).toBe(last)
  })

  it('names to a Player no character of the DM that they cannot know of', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const hidden = await db.scalar(`select ${s}.create_character($1,'The Drowned King') result`, [
      t.c,
    ])
    const free = await db.scalar(`select ${s}.create_character($1,'Tomas') result`, [t.c])
    const gone = await db.scalar(`select ${s}.create_character($1,'Nadie') result`, [t.c])
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: t.potion, quantity: 9, revision: 0 }])
    const lots = [{ lot_id: (await db.rpc.get(s, t.c)).lots[0]!.id, quantity: 1 }]
    for (const who of [hidden, free, gone, t.Sael]) await db.rpc.take(s, t.c, who, lots)
    await db.rpc.gold(s, t.c, null, 5)
    await db.rpc.gold(s, t.c, hidden, -5)
    // Not free: one is absent, one archived. Sael had a Player, so the table knows him.
    await db.absent(s, t, hidden, true)
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.archive_character($1,$2)`, [t.c, gone])
    await db.system(`update ${s}.characters set user_id = null where id = $1`, [t.Sael])
    const names = async () => {
      const seen = await db.rpc.get(s, t.c)
      const took = (seen.moves as StashMove[]).filter((m) => m.kind === 'took')
      return [...took, seen.gold_moves[0]!].map((m) => m.who?.name ?? null)
    }
    await db.asUser(t.bruna)
    expect(await names()).toEqual(['Sael', null, 'Tomas', null, null])
    const all = json([
      await db.rpc.get(s, t.c),
      await db.rpc.moves(s, t.c, 'things'),
      await db.rpc.moves(s, t.c, 'gold'),
    ])
    for (const secret of ['Drowned', hidden, 'Nadie', gone]) expect(all).not.toContain(secret)
    await db.asUser(t.dm)
    expect(await names()).toEqual([
      'Sael',
      'Nadie',
      'Tomas',
      'The Drowned King',
      'The Drowned King',
    ])
  })

  it('forgets the oldest empty things past a thousand, but none that can still be given back', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: t.potion, quantity: 2, revision: 0 }])
    await db.asUser(t.bruna)
    const taken = await db.rpc.take(s, t.c, t.Bruna, [
      { lot_id: (await db.rpc.get(s, t.c)).lots[0]!.id, quantity: 2 },
    ])
    const potionLot = (await db.lotsOf(s, t.c))[0]!.id
    // It is the oldest of all, and Bruna still has the two potions.
    await db.system(
      `update ${priv(s)}.stash_moves set created_at = now() - interval '900 days' where campaign_id = $1`,
      [t.c],
    )
    await db.system(
      `with made as (insert into ${priv(s)}.stash_lots(campaign_id, definition_id, quantity, source, notes, created_at)
         select $1, $2, 0, 'dm', 'old ' || g, now() - interval '800 days' from generate_series(1, 1004) g
         returning id, notes)
       insert into ${priv(s)}.stash_moves(campaign_id, group_id, kind, lot_id, quantity, by_dm, created_at)
         select $1, gen_random_uuid(), 'removed', id, 1, true,
             now() - interval '1 day' * substr(notes, 5)::int / 10 from made`,
      [t.c, t.rope],
    )
    const empty = () =>
      db.system<{ id: string; notes: string }>(
        `select id, notes from ${priv(s)}.stash_lots where campaign_id = $1 and quantity = 0`,
        [t.c],
      )
    const moves = () =>
      db.value<number>(
        `select count(*)::int result from ${priv(s)}.stash_moves where campaign_id = $1`,
        [t.c],
      )
    const before = await moves()
    const leave = async (notes: string) => {
      const item = await db.stack(s, t.c, t.Ilse, t.rope, 1, { notes })
      await db.asUser(t.ilse)
      return (await db.rpc.leave(s, t.c, t.Ilse, [{ item_id: item, quantity: 1 }])).stash
    }
    expect((await leave('new')).lots.map((l) => l.notes)).toEqual(['new'])
    const kept = await empty()
    expect(kept).toHaveLength(1000)
    expect(kept.some((l) => l.id === potionLot)).toBe(true)
    // The five that moved longest ago went, each with its move.
    for (const g of [1000, 1001, 1002, 1003, 1004])
      expect(kept.some((l) => l.notes === `old ${g}`)).toBe(false)
    expect(await moves()).toBe(before - 5 + 1)
    // At the ceiling nothing goes, and what was kept can be given back.
    await leave('newer')
    expect(await empty()).toHaveLength(1000)
    await db.asUser(t.bruna)
    expect((await db.rpc.giveBack(s, t.c, taken.group_id, t.Bruna)).quantity).toBe(2)
  })

  it('cleans up without reading every open taking, whoever holds the units', async () => {
    const t = await scene()
    // 1000 empty things and 20,000 takings of them that nobody gave back; the units are gone.
    await db.system(
      `with made as (insert into ${priv(s)}.stash_lots(campaign_id, definition_id, quantity, source, notes)
         select $1, $2, 0, 'dm', 'thing ' || g from generate_series(1, 1000) g returning id)
       insert into ${priv(s)}.stash_moves(campaign_id, group_id, kind, lot_id, quantity, by_dm, character_id, created_at)
         select $1, gen_random_uuid(), 'took', id, 1, false, $3, now() - row_number() over () * interval '1 minute'
           from made, generate_series(1, 20) g`,
      [t.c, t.rope, t.Bruna],
    )
    const empty = () =>
      db.value<number>(
        `select count(*)::int result from ${priv(s)}.stash_lots where campaign_id = $1 and quantity = 0`,
        [t.c],
      )
    /** The fastest of three leavings that each have one empty thing to take away. */
    const fastest = async (label: string) => {
      const times: number[] = []
      for (let i = 0; i < 3; i++) {
        await db.system(
          `insert into ${priv(s)}.stash_lots(campaign_id, definition_id, quantity, source, notes, created_at)
             values ($1, $2, 0, 'dm', $3, now() - interval '900 days')`,
          [t.c, t.rope, `${label} spare ${i}`],
        )
        const item = await db.stack(s, t.c, t.Ilse, t.rope, 1, { notes: `${label} ${i}` })
        await db.asUser(t.ilse)
        const from = performance.now()
        await db.rpc.leave(s, t.c, t.Ilse, [{ item_id: item, quantity: 1 }])
        times.push(performance.now() - from)
        expect(await empty()).toBe(1000)
      }
      return Math.min(...times)
    }
    expect(await fastest('gone')).toBeLessThan(700)
    // Half of them loose in the satchel of who took them, and all in that of who did not.
    await db.system(
      `insert into ${s}.inventory_items(campaign_id, character_id, definition_id, quantity, source, notes)
         select $1::uuid, $4::uuid, $2::uuid, 1, 'dm', 'thing ' || g from generate_series(1, 1000) g
         union all select $1::uuid, $3::uuid, $2::uuid, 1, 'dm', 'thing ' || g from generate_series(1, 500) g`,
      [t.c, t.rope, t.Bruna, t.Sael],
    )
    expect(await fastest('held')).toBeLessThan(700)
    expect(
      await db.value<number>(
        `select count(*)::int result from ${priv(s)}.stash_lots
          where campaign_id = $1 and notes like 'thing %' and substr(notes, 7)::int <= 500`,
        [t.c],
      ),
    ).toBe(500)
  })

  it('reads its movements by whole pages', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    for (let i = 0; i < 24; i++)
      await db.rpc.loot(s, t.c, [
        { stash: true, definition_id: t.potion, quantity: 1, revision: 0 },
        { stash: true, definition_id: t.rope, quantity: 1, revision: 0 },
      ])
    await db.asUser(t.bruna)
    const seen = await db.rpc.get(s, t.c)
    expect([seen.moves.length, seen.more_moves, seen.more_gold]).toEqual([40, true, false])
    const pages: StashMove[] = []
    let before: string | null = null
    do {
      const page = await db.rpc.moves(s, t.c, 'things', before, 7)
      pages.push(...page.moves)
      before = page.next_before
    } while (before)
    expect(pages).toHaveLength(48)
    expect(new Set(pages.map((m) => m.group_id)).size).toBe(24)
    for (const [of, rows] of [
      ['all', 5],
      ['things', 0],
      ['things', 101],
    ] as const)
      await expect(db.rpc.moves(s, t.c, of as 'things', null, rows)).rejects.toThrow(
        'Invalid request',
      )
  })

  it('loses and creates nothing in 300 operations at random', async () => {
    const t = await scene()
    let seed = 20261223
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296
    }
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
    const upTo = (n: number) => 1 + Math.floor(random() * n)
    const people = [
      { user: t.bruna, id: t.Bruna },
      { user: t.sael, id: t.Sael },
      { user: t.ilse, id: t.Ilse },
    ]
    await db.asUser(t.dm)
    const shop = await db.scalar(`select ${s}.save_shop($1,null,null,$2,$3) result`, [
      t.c,
      json({ name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
    const definitions = [t.potion, t.rope, await db.define(s, t.c, { name: 'Lamp', value_gp: 3 })]
    for (const p of people)
      for (const definition of definitions) {
        await db.stack(s, t.c, p.id, definition, upTo(9))
        await db.stack(s, t.c, p.id, definition, upTo(4), {
          source: 'player',
          custom_name: pick(['Red', 'Blue']),
        })
      }
    for (const p of people) await db.award(s, t, p.id, 200)

    type Totals = { units: Map<string, number>; gold: number }
    const totals = async (): Promise<Totals> => {
      const rows = await db.system<{ key: string; units: number }>(
        `select concat_ws('|', definition_id, source, coalesce(custom_name, '-'), coalesce(image_path, '-'), notes) key,
            sum(quantity)::int units from (
          select definition_id, source, custom_name, image_path, notes, quantity from ${s}.inventory_items where campaign_id = $1
          union all
          select definition_id, source, custom_name, image_path, notes, quantity from ${priv(s)}.stash_lots where campaign_id = $1) x
         where quantity > 0 group by 1 order by 1`,
        [t.c],
      )
      const gold = await db.value<number>(
        `select ((select sum(gold) from ${s}.character_resources where campaign_id = $1)
           + coalesce((select gold from ${priv(s)}.stashes where campaign_id = $1), 0))::float8 result`,
        [t.c],
      )
      return { units: new Map(rows.map((r) => [r.key, r.units])), gold }
    }
    const byDefinition = (totalsOf: Totals) => {
      const sum = new Map<string, number>()
      for (const [key, units] of totalsOf.units) {
        const id = key.slice(0, 36)
        sum.set(id, (sum.get(id) ?? 0) + units)
      }
      return sum
    }
    /** Each journal still adds up to what it tells: lots, the stash's gold, satchels and purses. */
    const broken = () =>
      db.value<number>(
        `select ((select count(*) from ${priv(s)}.stash_lots l where l.campaign_id = $1 and l.quantity <> (
              select coalesce(sum(case when m.kind in ('left', 'returned', 'loot') then m.quantity else -m.quantity end), 0)
                from ${priv(s)}.stash_moves m where m.lot_id = l.id))
          + (select count(*) from ${priv(s)}.stashes x where x.campaign_id = $1 and x.gold <> (
              select coalesce(sum(m.delta), 0) from ${priv(s)}.stash_moves m where m.campaign_id = $1))
          + (select count(*) from ${s}.character_resources r where r.campaign_id = $1 and r.gold <> (
              select coalesce(sum(g.delta), 0) from ${s}.gold_movements g where g.character_id = r.character_id))
          + (select count(*) from ${priv(s)}.stash_moves m where m.campaign_id = $1 and m.kind = 'took'
              and (m.returned < 0 or m.returned > m.quantity)))::int result`,
        [t.c],
      )

    const done: Record<string, number> = {}
    const refused: Record<string, number> = {}
    const groups: { group: string; id: string }[] = []
    const orders: string[] = []
    for (let turn = 0; turn < 300; turn++) {
      const before = await totals()
      const whole = await db.picture(s, t.c)
      const p = pick(people)
      const asDm = random() < 0.2
      const actor = asDm ? t.dm : p.user
      const operation = pick([
        'leave',
        'leave',
        'leave',
        'take',
        'take',
        'take',
        'back',
        'back',
        'in',
        'out',
        'share',
        'nowhere',
        'remove',
        'loot',
        'use',
        'sell',
        'revert',
        'away',
      ] as const)
      // What the operation adds from outside the group, or takes out of it.
      let units: [string, number] | null = null
      let coins = 0
      let result: unknown = null
      try {
        // In an order of their content, never of their ids, so the seed alone decides the run.
        const inOrder = <
          T extends {
            definition_id: string
            source: string
            custom_name: string | null
            quantity: number
          },
        >(
          list: T[],
        ) => {
          const key = (x: T) =>
            [definitions.indexOf(x.definition_id), x.source, x.custom_name, x.quantity].join('|')
          return list.filter((x) => x.quantity > 0).sort((a, b) => key(a).localeCompare(key(b)))
        }
        const lots = inOrder(await db.lotsOf(s, t.c))
        const held = inOrder(await db.satchel(s, p.id))
        await db.asUser(actor)
        const some = <T extends { id: string; quantity: number }>(list: T[], key: string) => {
          const from = Math.floor(random() * list.length)
          const chosen = [...list.slice(from), ...list.slice(0, from)].slice(0, upTo(3))
          return chosen.map((x) => ({
            [key]: x.id,
            quantity: upTo(x.quantity + (random() < 0.15 ? 2 : 0)),
          }))
        }
        if (operation === 'leave') result = await db.rpc.leave(s, t.c, p.id, some(held, 'item_id'))
        else if (operation === 'take') {
          const took = await db.rpc.take(s, t.c, p.id, some(lots, 'lot_id'))
          groups.push({ group: took.group_id, id: p.id })
          result = took
        } else if (operation === 'back') {
          const one = pick(groups)
          await db.asUser(asDm ? t.dm : people.find((x) => x.id === one.id)!.user)
          result = await db.rpc.giveBack(s, t.c, one.group, one.id)
        } else if (operation === 'in') result = await db.rpc.gold(s, t.c, p.id, upTo(9000) / 100)
        else if (operation === 'out') result = await db.rpc.gold(s, t.c, p.id, -upTo(9000) / 100)
        else if (operation === 'share') {
          const seen = (await db.rpc.get(s, t.c)).gold
          const chosen = people.filter(() => random() < 0.7).map((x) => x.id)
          result = await db.rpc.share(s, t.c, chosen, seen)
        } else if (operation === 'nowhere') {
          const amount = pick([-7, 20, 33.33])
          await db.asUser(t.dm)
          result = await db.rpc.gold(s, t.c, null, amount)
          coins = amount
        } else if (operation === 'remove') {
          const one = pick(lots)
          const quantity = upTo(one.quantity)
          await db.asUser(t.dm)
          result = await db.rpc.remove(s, t.c, [{ lot_id: one.id, quantity }])
          units = [one.definition_id, -quantity]
        } else if (operation === 'loot') {
          const definition_id = pick(definitions)
          const [here, there] = [upTo(4), upTo(3)]
          await db.asUser(t.dm)
          result = await db.rpc.loot(
            s,
            t.c,
            [
              { stash: true, definition_id, quantity: here, revision: 0 },
              { character_id: p.id, definition_id, quantity: there, revision: 0 },
            ],
            { stash: 5 },
          )
          units = [definition_id, here + there]
          coins = 5
        } else if (operation === 'use') {
          const one = pick(held.filter((i) => i.definition_id === t.potion))
          const quantity = upTo(one.quantity)
          await db.db.query(`select ${s}.use_item($1,$2,$3,$4,$5)`, [
            t.c,
            one.id,
            one.revision,
            quantity,
            randomUUID(),
          ])
          result = true
          units = [t.potion, -quantity]
        } else if (operation === 'sell') {
          const definition_id = pick(definitions)
          const quantity = upTo(3)
          const sold = await db.scalar<Order>(
            `select ${s}.sell_to_shop($1,$2,$3,$4,'',$5,$6) result`,
            [t.c, shop, p.id, json([{ definition_id, quantity }]), randomUUID(), random() < 0.6],
          )
          orders.push(sold.order_id)
          result = sold
          units = [definition_id, -quantity]
          coins = sold.total
        } else if (operation === 'revert') {
          const at = Math.floor(random() * orders.length)
          const [line] = await db.system<{ definition_id: string; quantity: number }>(
            `select definition_id, quantity from ${s}.shop_order_lines where order_id = $1`,
            [orders[at]!],
          )
          await db.asUser(t.dm)
          const back = await db.scalar<{ refunded: number }>(
            `select ${s}.revert_order($1,$2,null,$3) result`,
            [t.c, orders[at]!, randomUUID()],
          )
          orders.splice(at, 1)
          result = back
          units = [line!.definition_id, line!.quantity]
          coins = -back.refunded
        } else {
          // Somebody absent comes back sooner than somebody else leaves.
          const away = await db.value<string | null>(
            `select min(id::text) result from ${s}.characters where campaign_id = $1 and absent`,
            [t.c],
          )
          await db.absent(s, t, away ?? p.id, away === null)
          result = true
        }
      } catch (error) {
        // Only refusals the rules foresee, or nothing to choose from.
        expect(String(error), `turn ${turn}: ${operation}`).toMatch(
          /Insufficient (quantity|gold|items)|Nothing to return|Character (unavailable|absent)|Invalid request|Item unavailable|Forbidden|of undefined/,
        )
      }
      const after = await totals()
      const name = `turn ${turn}: ${operation}`
      if (result === null) {
        refused[operation] = (refused[operation] ?? 0) + 1
        expect(await db.picture(s, t.c), name).toBe(whole)
        continue
      }
      done[operation] = (done[operation] ?? 0) + 1
      expect(Math.round(after.gold * 100), name).toBe(Math.round((before.gold + coins) * 100))
      if (units === null) expect([...after.units], name).toEqual([...before.units])
      else {
        const expected = byDefinition(before)
        expected.set(units[0], (expected.get(units[0]) ?? 0) + units[1])
        for (const [id, n] of byDefinition(after)) expect(n, name).toBe(expected.get(id))
        for (const [id, n] of expected) if (n > 0) expect(byDefinition(after).get(id), name).toBe(n)
      }
      expect(await broken(), name).toBe(0)
    }
    // The run did something of everything, and was refused things too.
    for (const operation of [
      'leave',
      'take',
      'back',
      'in',
      'out',
      'share',
      'nowhere',
      'remove',
      'loot',
      'use',
      'sell',
      'revert',
      'away',
    ])
      expect(done[operation] ?? 0, operation).toBeGreaterThan(1)
    expect(Object.values(refused).reduce((a, b) => a + b, 0)).toBeGreaterThan(20)
  }, 240000)
})

it('goes with its campaign, runs twice, and grants nothing to anybody by default', async () => {
  for (const s of schemas) {
    const t = await db.table(s)
    await db.asUser(t.dm)
    const rope = await db.define(s, t.c, { name: 'Rope' })
    await db.rpc.loot(s, t.c, [{ stash: true, definition_id: rope, quantity: 1, revision: 0 }], {
      stash: 3,
    })
    const before = await db.picture(s, t.c)
    for (const file of Object.values(files)) await db.db.exec(sqlOf(file))
    expect(await db.picture(s, t.c)).toBe(before)
    // As delete_my_account does with a campaign nobody else plays.
    for (const table of ['character_events', 'inventory_events', 'inventory_items'])
      await db.system(`delete from ${s}.${table} where campaign_id = $1`, [t.c])
    await db.system(`delete from ${s}.campaigns where id = $1`, [t.c])
    for (const table of ['stashes', 'stash_lots', 'stash_moves'])
      expect(
        await db.value(
          `select count(*)::int result from ${priv(s)}.${table} where campaign_id = $1`,
          [t.c],
        ),
      ).toBe(0)
  }
  const open = await db.system<{ fn: string }>(
    `select p.oid::regprocedure::text fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (p.proname like '%stash%' or p.proname in ('lot_add', 'lot_take', 'stack_add', 'stack_take'))
        and n.nspname in ('public', 'private', 'pre', 'pre_private')
        and (has_function_privilege('anon', p.oid, 'execute')
          or (n.nspname in ('private', 'pre_private') and has_function_privilege('authenticated', p.oid, 'execute'))
          or (p.provolatile <> 'i' and not p.prosecdef)
          or p.proconfig is distinct from array['search_path=""'])`,
  )
  expect(open).toEqual([])
  expect(
    await db.value(
      "select count(*)::int result from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stash_signals'",
    ),
  ).toBe(2)
})
