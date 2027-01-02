import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { json, openStash, priv, schemas, type Row, type StashDb } from './stash-fixture.ts'

// RYT-290: what a character wears counts. Attunement, one step to change a piece, the hit points of a worn
// Constitution, and armour class with the rules of training; who may do each thing.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
  await db.open()
}, 300_000)
afterAll(() => db.db.close())

const abilities = (over: Row = {}) => ({
  str: 14,
  dex: 14,
  con: 14,
  int: 10,
  wis: 12,
  cha: 10,
  ...over,
})
const none = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }
const items = {
  mail: {
    name: 'Chain mail',
    category: 'armor',
    slot_kind: 'body',
    properties: { base: 16, dexCap: 0, strReq: 13 },
  },
  shield: {
    name: 'Shield +1',
    category: 'shield',
    slot_kind: 'shield',
    properties: { acBonus: 3 },
  },
  sword: {
    name: 'Longsword',
    category: 'weapon',
    slot_kind: 'one_hand',
    properties: { dice: '1d8' },
  },
  great: {
    name: 'Greatsword',
    category: 'weapon',
    slot_kind: 'two_hands',
    properties: { dice: '2d6' },
  },
  ring: {
    name: 'Ring of Protection',
    slot_kind: 'ring',
    properties: { attunement: true, effects: { acBonus: 1, saveBonus: 1 } },
  },
  cloak: {
    name: 'Cloak of Protection',
    slot_kind: 'cloak',
    properties: { attunement: true, effects: { acBonus: 1, saveBonus: 1 } },
  },
  amulet: {
    name: 'Amulet of Health',
    slot_kind: 'neck',
    properties: { attunement: true, effects: { abilitySet: { con: 19 } } },
  },
  bracers: {
    name: 'Bracers of Defense',
    slot_kind: 'wrists',
    properties: { attunement: true, effects: { acBonus: 2, unarmored: true } },
  },
  gloves: { name: 'Gloves', slot_kind: 'hands', properties: {} },
  stone: {
    name: 'Ioun Stone',
    slot_kind: 'none',
    properties: { attunement: true, effects: { acBonus: 1 } },
  },
  robe: {
    name: 'Robe of the Archmagi',
    slot_kind: 'body',
    properties: { attunement: true, effects: { unarmoredBase: 15 } },
  },
} satisfies Record<string, Row>
type Key = keyof typeof items

describe.each(schemas)('%s what is worn', (s) => {
  async function scene(build: Row = {}, level = 5) {
    const t = await db.table(s)
    const who = t.characters.Bruna!
    await db.system(
      `update ${s}.character_sheets set build = $2, level = $3, max_hp = 44, status = 'complete' where character_id = $1`,
      [
        who,
        json({
          classKey: 'fighter',
          baseAbilities: abilities(),
          bonuses: none,
          features: [],
          ...build,
        }),
        level,
      ],
    )
    await db.system(`update ${s}.character_vitals set current_hp = 44 where character_id = $1`, [
      who,
    ])
    await db.asUser(t.dm)
    const ids = {} as Record<Key, string>
    for (const key of Object.keys(items) as Key[]) ids[key] = await db.define(s, t.c, items[key])
    const give = (key: Key, n = 1, over = {}) => db.stack(s, t.c, who, ids[key], n, over)
    return { ...t, who, ids, give }
  }
  const row = async (id: string) =>
    (
      await db.system<{
        revision: number
        equipped_slot: string | null
        quantity: number
        attunement: string | null
        custom_name: string | null
      }>(
        `select revision::int revision, equipped_slot, quantity, attunement, custom_name from ${s}.inventory_items where id = $1`,
        [id],
      )
    )[0]!
  const sheet = async (who: string) =>
    (
      await db.system<{
        armor_class: number
        max_hp: number
        equipment_hp: number
        revision: number
        current_hp: number
      }>(
        `select c.armor_class, c.max_hp, c.equipment_hp, c.revision::int revision, v.current_hp from ${s}.character_sheets c
         join ${s}.character_vitals v using (character_id) where c.character_id = $1`,
        [who],
      )
    )[0]!
  /** Calls as `user`, with the revision read before changing hands. */
  const act = async <T>(
    user: string,
    sql: string,
    args: (revision: number) => unknown[],
    id: string,
    revision?: number,
  ) => {
    const seen = revision ?? (await row(id)).revision
    await db.asUser(user)
    return db.scalar<T>(`select ${s}.${sql} result`, args(seen))
  }
  const wear = (
    user: string,
    c: string,
    id: string,
    slot: string,
    key: string = randomUUID(),
    revision?: number,
  ) =>
    act<Row & { item_id: string; away: string[] }>(
      user,
      'wear_item($1,$2,$3,$4,$5)',
      (seen) => [c, id, seen, slot, key],
      id,
      revision,
    )
  const off = (user: string, c: string, id: string) =>
    act<Row>(user, 'unequip_item($1,$2,$3,$4)', (seen) => [c, id, seen, randomUUID()], id)
  const attune = (user: string, c: string, id: string, step: string) =>
    act<Row>(
      user,
      'set_attunement($1,$2,$3,$4,$5)',
      (seen) => [c, id, seen, step, randomUUID()],
      id,
    )
  const discard = (user: string, c: string, id: string) =>
    act<Row>(user, 'remove_item($1,$2,$3,1,$4)', (seen) => [c, id, seen, randomUUID()], id)

  it('counts magic only with attunement, and up to three', async () => {
    const t = await scene()
    const [mail, shield, ring, cloak, amulet, stone] = [
      await t.give('mail'),
      await t.give('shield'),
      await t.give('ring'),
      await t.give('cloak'),
      await t.give('amulet'),
      await t.give('stone'),
    ]
    await wear(t.bruna, t.c, mail, 'body')
    await wear(t.bruna, t.c, shield, 'off_hand')
    await wear(t.bruna, t.c, ring, 'ring_1')
    expect((await sheet(t.who)).armor_class).toBe(19)
    await attune(t.bruna, t.c, ring, 'ask')
    expect((await sheet(t.who)).armor_class).toBe(19)
    // The DM needs no rest; the Player cannot skip it.
    await expect(attune(t.bruna, t.c, ring, 'finish')).rejects.toThrow(/Forbidden/)
    await attune(t.dm, t.c, ring, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(20)
    await wear(t.dm, t.c, cloak, 'cloak')
    await attune(t.dm, t.c, cloak, 'finish')
    // Without a place of its own it works once attuned.
    await attune(t.dm, t.c, stone, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(22)
    await wear(t.dm, t.c, amulet, 'neck')
    await expect(attune(t.dm, t.c, amulet, 'ask')).rejects.toThrow(/Attunement full/)
    await attune(t.bruna, t.c, stone, 'end')
    expect((await sheet(t.who)).armor_class).toBe(21)
    await expect(attune(t.bruna, t.c, mail, 'ask')).rejects.toThrow(/Not attunable/)
  })

  it('gives and takes back the hit points of a worn Constitution', async () => {
    const t = await scene()
    const amulet = await t.give('amulet')
    await wear(t.dm, t.c, amulet, 'neck')
    const before = await sheet(t.who)
    await attune(t.dm, t.c, amulet, 'finish')
    const on = await sheet(t.who)
    expect(on).toMatchObject({ max_hp: 54, equipment_hp: 10, current_hp: 44 })
    expect(on.revision).toBe(before.revision + 1)
    await db.system(`update ${s}.character_vitals set current_hp = 54 where character_id = $1`, [
      t.who,
    ])
    await off(t.dm, t.c, amulet)
    expect(await sheet(t.who)).toMatchObject({ max_hp: 44, equipment_hp: 0, current_hp: 44 })
  })

  it('a save of the sheet answers with the revision the sheet has', async () => {
    const t = await scene()
    const amulet = await t.give('amulet')
    await wear(t.dm, t.c, amulet, 'neck')
    await attune(t.dm, t.c, amulet, 'finish')
    const now = await sheet(t.who)
    await db.asUser(t.dm)
    const saved = await db.scalar<number>(
      `select ${s}.save_character_sheet($1,$2,$3,6,60,16,$4,false,$5)::int result`,
      [
        t.c,
        t.who,
        now.revision,
        json({ classKey: 'fighter', baseAbilities: abilities(), bonuses: none, features: [] }),
        randomUUID(),
      ],
    )
    const after = await sheet(t.who)
    expect(after.revision).toBe(saved)
    // One more level of the same amulet.
    expect(after).toMatchObject({ max_hp: 62, equipment_hp: 12 })
  })

  it('changes a piece in one step and puts away what was there', async () => {
    const t = await scene()
    const [sword, shield, great] = [
      await t.give('sword'),
      await t.give('shield'),
      await t.give('great'),
    ]
    await wear(t.bruna, t.c, sword, 'main_hand')
    await wear(t.bruna, t.c, shield, 'off_hand')
    const key = randomUUID()
    const { revision } = await row(great)
    const answer = await wear(t.bruna, t.c, great, 'main_hand', key, revision)
    expect([...answer.away].sort()).toEqual([t.ids.sword, t.ids.shield].sort())
    expect(await wear(t.bruna, t.c, great, 'main_hand', key, revision)).toEqual(answer)
    expect([(await row(sword)).equipped_slot, (await row(shield)).equipped_slot]).toEqual([
      null,
      null,
    ])
    await wear(t.bruna, t.c, shield, 'off_hand')
    expect((await row(great)).equipped_slot).toBeNull()
    await expect(wear(t.bruna, t.c, sword, 'neck')).rejects.toThrow(/Wrong slot/)
    await expect(wear(t.bruna, t.c, sword, 'main_hand', randomUUID(), 99)).rejects.toThrow(
      /Stale revision/,
    )
  })

  it('gloves and bracers are worn together, and bracers ask for no armour', async () => {
    const t = await scene()
    const [gloves, bracers, mail] = [
      await t.give('gloves'),
      await t.give('bracers'),
      await t.give('mail'),
    ]
    await wear(t.dm, t.c, gloves, 'hands')
    await wear(t.dm, t.c, bracers, 'wrists')
    await attune(t.dm, t.c, bracers, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(14)
    await wear(t.dm, t.c, mail, 'body')
    expect((await sheet(t.who)).armor_class).toBe(16)
  })

  it('a shield does not protect who is not trained, unless the sheet says so', async () => {
    const t = await scene({ classKey: 'wizard' })
    const shield = await t.give('shield')
    await wear(t.bruna, t.c, shield, 'off_hand')
    expect((await sheet(t.who)).armor_class).toBe(12)
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.set_character_training($1,$2,'shield',true) result`, [t.c, t.who])
    expect((await sheet(t.who)).armor_class).toBe(15)
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.set_character_training($1,$2,'shield',null) result`, [t.c, t.who])
    expect((await sheet(t.who)).armor_class).toBe(12)
    await db.asUser(t.bruna)
    await expect(
      db.scalar(`select ${s}.set_character_training($1,$2,'boats',true) result`, [t.c, t.who]),
    ).rejects.toThrow(/Invalid request/)
  })

  it('a robe gives its own armour class', async () => {
    const t = await scene({ classKey: 'wizard' })
    const robe = await t.give('robe')
    await wear(t.dm, t.c, robe, 'body')
    expect((await sheet(t.who)).armor_class).toBe(12)
    await attune(t.dm, t.c, robe, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(17)
  })

  it('the attunement follows the units and ends with the last one', async () => {
    const t = await scene()
    const pair = await t.give('ring', 2)
    await attune(t.dm, t.c, pair, 'finish')
    const worn = await wear(t.dm, t.c, pair, 'ring_1')
    expect((await sheet(t.who)).armor_class).toBe(13)
    await expect(attune(t.dm, t.c, worn.item_id, 'ask')).rejects.toThrow(/Already attuned/)
    // The loose unit goes: the worn one keeps it.
    await discard(t.dm, t.c, pair)
    expect((await row(worn.item_id)).attunement).toBe('attuned')
    expect((await sheet(t.who)).armor_class).toBe(13)
    await discard(t.dm, t.c, worn.item_id)
    expect((await row(worn.item_id)).attunement).toBeNull()
    expect((await sheet(t.who)).armor_class).toBe(12)
  })

  it('an item without a place that leaves takes its effect with it', async () => {
    const t = await scene()
    const stone = await t.give('stone')
    await attune(t.dm, t.c, stone, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(13)
    await db.asUser(t.bruna)
    await db.rpc.leave(s, t.c, t.who, [{ item_id: stone, quantity: 1 }])
    expect((await sheet(t.who)).armor_class).toBe(12)
  })

  it('a rest completes the one that waits, and only one waits', async () => {
    const t = await scene()
    const [ring, cloak] = [await t.give('ring'), await t.give('cloak')]
    await attune(t.bruna, t.c, ring, 'ask')
    await attune(t.bruna, t.c, cloak, 'ask')
    expect([(await row(ring)).attunement, (await row(cloak)).attunement]).toEqual([null, 'pending'])
    const [effect] = await db.system<{ e: Row }>(
      `select ${priv(s)}.rest_apply($1,$2,'short',0,null) e`,
      [t.c, t.who],
    )
    expect(effect!.e).toMatchObject({ can_rest: true, attuned_item: cloak })
    expect((await row(cloak)).attunement).toBe('attuned')
    const [log] = await db.system<Row>(
      `select kind, quantity_delta, after_value from ${s}.inventory_events where character_id = $1 order by created_at desc limit 1`,
      [t.who],
    )
    expect(log).toMatchObject({
      kind: 'equip',
      quantity_delta: 0,
      after_value: { attunement: 'attuned', rested: true },
    })
    const [again] = await db.system<{ e: Row }>(
      `select ${priv(s)}.rest_apply($1,$2,'short',0,null) e`,
      [t.c, t.who],
    )
    expect(again!.e).not.toHaveProperty('attuned')
  })

  it('takes off a piece with its own name without losing it', async () => {
    const t = await scene()
    await t.give('sword', 2)
    const mine = await t.give('sword', 1, { custom_name: 'Dawn' })
    await wear(t.bruna, t.c, mine, 'main_hand')
    await off(t.bruna, t.c, mine)
    expect(await row(mine)).toMatchObject({ custom_name: 'Dawn', quantity: 1, equipped_slot: null })
  })

  it('refuses effects that nobody would apply', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    for (const properties of [
      { effects: { luck: 1 } },
      { effects: { resistances: ['sadness'] } },
      { effects: { abilitySet: { con: 99 } } },
      { attunement: 'yes' },
      { bases: [3] },
      { effects: [] },
      { effects: { senses: { smell: 3 } } },
    ])
      await expect(db.define(s, t.c, { name: 'Odd', properties })).rejects.toThrow(
        /Invalid request/,
      )
  })

  it('keeps every effect that the items of the SRD have', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const { entries } = JSON.parse(
      readFileSync('tests/fixtures/srd/items/magic-items.json', 'utf8'),
    ) as { entries: { key: string; data: { index: { properties: Row; slot_kind: string } } }[] }
    for (const { key, data } of entries) {
      const { properties, slot_kind } = data.index
      if (!properties.effects && !properties.bases && slot_kind !== 'wrists') continue
      const id = await db.define(s, t.c, { name: key, slot_kind, properties })
      const [kept] = await db.system<{ properties: Row }>(
        `select properties from ${s}.item_definitions where id = $1`,
        [id],
      )
      expect(kept!.properties, key).toEqual(properties)
      await db.asUser(t.dm)
    }
  })

  it('with two copies on, one attunement makes only one work', async () => {
    const t = await scene()
    const one = await t.give('ring', 2)
    await wear(t.bruna, t.c, one, 'ring_1')
    await wear(t.bruna, t.c, one, 'ring_2')
    await attune(t.dm, t.c, one, 'finish')
    expect((await sheet(t.who)).armor_class).toBe(13)
  })

  it('a rest tells what was attuned to its Player and the DM, by its name alone', async () => {
    const t = await scene()
    await db.asUser(t.dm)
    const secret = await db.define(s, t.c, {
      name: 'Ring of whispers',
      description: 'The secret text of the item.',
      slot_kind: 'ring',
      properties: { attunement: true },
    })
    const ring = await db.stack(s, t.c, t.who, secret, 1, { equipped_slot: 'ring_1' })
    await attune(t.bruna, t.c, ring, 'ask')
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.request_rest($1,'short',$2) result`, [t.c, randomUUID()])
    const open = (
      await db.system<{ id: string }>(
        `select id from ${s}.rest_requests where campaign_id = $1 and status = 'open'`,
        [t.c],
      )
    )[0]!.id
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.resolve_rest_now($1,$2) result`, [t.c, open])
    expect((await row(ring)).attunement).toBe('attuned')
    type State = { participants: { id: string; effect: { attuned?: { name: string } } | null }[] }
    const told = async (user: string) => {
      await db.asUser(user)
      const state = await db.scalar<State>(`select ${s}.get_rest_state($1) result`, [t.c])
      expect(JSON.stringify(state)).not.toMatch(/secret|attuned_item/)
      return state.participants.find((person) => person.id === t.who)!.effect?.attuned?.name
    }
    expect(await told(t.bruna)).toBe('Ring of whispers')
    expect(await told(t.dm)).toBe('Ring of whispers')
    expect(await told(t.ilse)).toBeUndefined()
    await db.asUser(t.ilse)
    await expect(
      db.db.query(`select outcome from ${s}.rest_requests where campaign_id = $1`, [t.c]),
    ).rejects.toThrow(/permission denied/)
    expect(
      (
        await db.db.query(`select id, revision from ${s}.rest_requests where campaign_id = $1`, [
          t.c,
        ])
      ).rows,
    ).toHaveLength(1)
  })

  it('no number of an item or of a sheet can stop a rest, a roll or a save', async () => {
    const t = await scene({ hitDie: 10 })
    await db.asUser(t.dm)
    const bad = (properties: Row) =>
      db.define(s, t.c, {
        name: 'Odd',
        slot_kind: 'ring',
        properties: { attunement: true, ...properties },
      })
    for (const properties of [
      { acBonus: 1.5 },
      { acBonus: 99999999999 },
      { base: -1 },
      { dexCap: 'two' },
      { ranged: 'yes' },
      { effects: { acBonus: 50 } },
      { effects: { hpPerLevel: 99 } },
      { effects: { senses: { fly: 60 } } },
    ])
      await expect(bad(properties)).rejects.toThrow(/Invalid request/)
    // A whole number written with its decimals counts, and a stored one that is not whole never raises.
    await db.asUser(t.dm)
    const ring = await bad({ effects: { acBonus: 1 } })
    await db.system(
      `update ${s}.item_definitions set properties = '{"attunement": true, "acBonus": "x", "effects":
        {"acBonus": 1.0, "checkBonus": 1.0, "hpPerLevel": 1.0, "unarmored": "maybe"}}'::jsonb where id = $1`,
      [ring],
    )
    const worn = await db.stack(s, t.c, t.who, ring, 1, { equipped_slot: 'ring_1' })
    await db.system(
      `update ${s}.character_sheets set build = jsonb_set(build, '{baseAbilities,con}', '-3998') where character_id = $1`,
      [t.who],
    )
    await attune(t.dm, t.c, worn, 'finish')
    const now = await sheet(t.who)
    expect([now.armor_class, now.max_hp, now.equipment_hp]).toEqual([13, 49, 5])
    await db.db.exec('reset role')
    expect(await db.scalar(`select ${priv(s)}.initiative_cap($1,$2) result`, [t.c, t.who])).toBe(3)
  })

  it('a maximum that reaches its floor comes back whole', async () => {
    const t = await scene()
    await db.system(`update ${s}.character_sheets set max_hp = 20 where character_id = $1`, [t.who])
    await db.asUser(t.dm)
    const curse = await db.define(s, t.c, {
      name: 'Curse',
      slot_kind: 'ring',
      properties: { effects: { hpPerLevel: -5 } },
    })
    const ring = await db.stack(s, t.c, t.who, curse, 1)
    await wear(t.bruna, t.c, ring, 'ring_1')
    expect((await sheet(t.who)).max_hp).toBe(1)
    await off(t.bruna, t.c, ring)
    expect(await sheet(t.who)).toMatchObject({ max_hp: 20, equipment_hp: 0 })
  })

  it('an item that stops asking ends its attunements, and two made one keep theirs', async () => {
    const t = await scene()
    const [ring, cloak] = [await t.give('ring'), await t.give('cloak')]
    await attune(t.dm, t.c, ring, 'finish')
    await attune(t.dm, t.c, cloak, 'finish')
    const definition = (id: string) =>
      db.system<{ revision: number }>(
        `select revision::int revision from ${s}.item_definitions where id = $1`,
        [id],
      )
    await db.system(`update ${s}.item_definitions set properties = '{}' where id = $1`, [
      t.ids.ring,
    ])
    expect((await row(ring)).attunement).toBeNull()
    await db.asUser(t.dm)
    const other = await db.define(s, t.c, items.cloak)
    await db.stack(s, t.c, t.who, other, 1)
    const [[from], [to]] = [await definition(t.ids.cloak), await definition(other)]
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.merge_item_definitions($1,$2,$3,$4,$5,$6) result`, [
      t.c,
      t.ids.cloak,
      other,
      from!.revision,
      to!.revision,
      randomUUID(),
    ])
    expect(
      await db.system(
        `select attunement from ${s}.inventory_items where definition_id = $1 and quantity > 0`,
        [other],
      ),
    ).toEqual([{ attunement: 'attuned' }])
  })

  it('an attunement that passes to another unit leaves none behind, with more rows than a loop reads at once', async () => {
    const t = await scene()
    // The attuned one is the tenth, and those to which its mark may pass come after it.
    let n = 0
    const many = async (kept?: string) => {
      await db.system(`delete from ${s}.inventory_items where character_id = $1`, [t.who])
      const put = (definition: string, source: string, name: string | null, mark: string | null) =>
        db.system(
          `insert into ${s}.inventory_items(id, campaign_id, character_id, definition_id, quantity, source, custom_name,
             attunement, created_at) values ($1,$2,$3,$4,1,$5,$6,$7, now() + $8 * interval '1 second')`,
          [
            `${s === 'pre' ? 'e' : 'd'}0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
            t.c,
            t.who,
            definition,
            source,
            name,
            mark,
            n,
          ],
        )
      if (kept) await put(kept, 'dm', null, null)
      for (let i = 0; i < 9; i++) await put(t.ids.ring, 'dm', `Ring ${i}`, null)
      await put(t.ids.ring, 'dm', null, 'attuned')
      for (let i = 0; i < 4; i++) await put(t.ids.ring, 'player', `Own ${i}`, null)
    }
    const left = async () =>
      (
        await db.system<{ n: number }>(
          `select coalesce(sum(quantity), 0)::int n from ${s}.inventory_items where character_id = $1 and definition_id = $2`,
          [t.who, t.ids.ring],
        )
      )[0]!.n
    await many()
    await db.asUser(t.dm)
    const other = await db.define(s, t.c, { ...items.ring, name: 'Another ring' })
    const revisions = await db.system<{ id: string; revision: number }>(
      `select id, revision::int revision from ${s}.item_definitions where id = any($1)`,
      [[t.ids.ring, other]],
    )
    const revision = (id: string) => revisions.find((one) => one.id === id)!.revision
    await many()
    await db.asUser(t.dm)
    const archive = (at: string) =>
      db.system(
        `update ${s}.characters set archived_at = ${at}, is_active = ${at} is null where id = $1`,
        [t.who],
      )
    await archive('now()')
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.stash_all_of($1,$2,$3) result`, [t.c, t.who, randomUUID()])
    expect(await left()).toBe(0)
    await archive('null')
    await many(other)
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.merge_item_definitions($1,$2,$3,$4,$5,$6) result`, [
      t.c,
      t.ids.ring,
      other,
      revision(t.ids.ring),
      revision(other),
      randomUUID(),
    ])
    expect(await left()).toBe(0)
  })

  it('an item that begins to ask finds nobody attuned, and a maximum below the worn part leaves no debt', async () => {
    const t = await scene()
    const gloves = await t.give('gloves')
    await db.system(`update ${s}.inventory_items set attunement = 'attuned' where id = $1`, [
      gloves,
    ])
    await db.system(
      `update ${s}.item_definitions set properties = '{"attunement": true}' where id = $1`,
      [t.ids.gloves],
    )
    expect((await row(gloves)).attunement).toBeNull()
    const amulet = await t.give('amulet')
    await wear(t.bruna, t.c, amulet, 'neck')
    await attune(t.dm, t.c, amulet, 'finish')
    await db.system(
      `update ${s}.character_sheets set max_hp = 5, level = level where character_id = $1`,
      [t.who],
    )
    await off(t.bruna, t.c, amulet)
    expect(await sheet(t.who)).toMatchObject({ max_hp: 1, equipment_hp: 0 })
  })

  it('a repeated training changes nothing, and a sheet that is not begun has none', async () => {
    const t = await scene({ classKey: 'wizard' })
    await db.asUser(t.bruna)
    const train = (known: boolean | null) =>
      db.scalar<number>(`select ${s}.set_character_training($1,$2,'heavy',$3) result`, [
        t.c,
        t.who,
        known,
      ])
    const first = await train(true)
    expect(await train(true)).toBe(first)
    await db.system(`update ${s}.character_sheets set build = '{}' where character_id = $1`, [
      t.who,
    ])
    await db.asUser(t.bruna)
    await expect(train(true)).rejects.toThrow(/Character unavailable/)
  })

  it('initiative and hit dice use the abilities with what is worn', async () => {
    const t = await scene({ hitDie: 10 })
    const cap = () =>
      db.scalar<number>(`select ${priv(s)}.initiative_cap($1,$2) result`, [t.c, t.who])
    const con = async () =>
      (
        await db.scalar<{ con_mod: number }>(
          `select ${priv(s)}.rest_effect($1,$2,'short',0,0) result`,
          [t.c, t.who],
        )
      ).con_mod
    await db.db.exec('reset role')
    expect([await cap(), await con()]).toEqual([2, 2])
    await db.asUser(t.dm)
    const quick = await db.define(s, t.c, {
      name: 'Gloves of Dexterity',
      slot_kind: 'hands',
      properties: { effects: { abilitySet: { dex: 19 }, checkBonus: 1 } },
    })
    await db.stack(s, t.c, t.who, quick, 1, { equipped_slot: 'hands' })
    const amulet = await t.give('amulet')
    await wear(t.bruna, t.c, amulet, 'neck')
    await db.db.exec('reset role')
    // The amulet is on and nobody is attuned to it: its magic waits.
    expect([await cap(), await con()]).toEqual([5, 2])
    await attune(t.dm, t.c, amulet, 'finish')
    await db.db.exec('reset role')
    expect([await cap(), await con()]).toEqual([5, 4])
  })

  it('nobody else wears, attunes or trains for a character', async () => {
    const t = await scene()
    const ring = await t.give('ring')
    const { revision } = await row(ring)
    const other = await db.table(s)
    const calls: [string, unknown[]][] = [
      [`select ${s}.wear_item($1,$2,$3,'ring_1',$4) result`, [t.c, ring, revision, randomUUID()]],
      [`select ${s}.set_attunement($1,$2,$3,'ask',$4) result`, [t.c, ring, revision, randomUUID()]],
      [
        `select ${s}.set_attunement($1,$2,$3,'finish',$4) result`,
        [t.c, ring, revision, randomUUID()],
      ],
      [`select ${s}.set_character_training($1,$2,'heavy',true) result`, [t.c, t.who]],
    ]
    for (const user of [t.ilse, other.dm, other.bruna]) {
      for (const [sql, args] of calls) {
        await db.asUser(user)
        await expect(db.scalar(sql, args)).rejects.toThrow(/Forbidden/)
      }
    }
    await db.db.exec(
      "reset role; set role anon; select set_config('request.jwt.claim.sub', '', false)",
    )
    for (const [sql, args] of calls)
      await expect(db.db.query(sql, args)).rejects.toThrow(/permission denied/)
    // Nobody signed in reaches a helper, by its own name and arguments.
    const helpers = await db.system<{ name: string; open: boolean }>(
      `select p.proname name, has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('anon', p.oid, 'execute') open
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = $1 and p.proname = any($2)`,
      [
        priv(s),
        [
          'whole_between',
          'item_effects',
          'item_properties',
          'is_attuned',
          'worn_items',
          'worn_ability',
          'worn_score',
          'initiative_cap',
          'knows_shield',
          'recompute_worn',
          'recompute_armor_class',
          'equip_stack',
          'unequip_stack',
          'attuned_count',
          'attune',
          'rest_apply',
          'rest_told',
          'rest_state',
          'rest_effect',
          'attunement_follows_units',
          'worn_follows_definition',
          'sheet_armor_class_follows_equipment',
        ],
      ],
    )
    expect(helpers).toHaveLength(22)
    expect(helpers.filter((helper) => helper.open)).toEqual([])
    expect((await row(ring)).attunement).toBeNull()
  })
})
