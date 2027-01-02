import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { json, openStash, priv, schemas, type Row, type StashDb } from './stash-fixture.ts'

// RYT-293: what an item hides from who carries it. Nothing hidden leaves the server, each layer is told at its
// time, and a curse holds by every way of letting go.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
  await db.open()
}, 300_000)
afterAll(() => db.db.close())

const abilities = { str: 14, dex: 14, con: 14, int: 10, wis: 12, cha: 10 }
const none = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }
/** Each says TRUTH or CURSE where only the DM may read it. */
const items = {
  sword: {
    name: 'TRUTH sword +1',
    category: 'weapon',
    slot_kind: 'one_hand',
    rarity: 'uncommon',
    value_gp: 400,
    description: 'TRUTH: +1 to hit.',
    properties: { dice: '1d8', damageType: 'slashing', attackBonus: 1, damageBonus: 1 },
  },
  axe: {
    name: 'CURSE berserker',
    category: 'weapon',
    slot_kind: 'two_hands',
    rarity: 'rare',
    description:
      'Weapon, rare.\n\nYou gain +1.\n\nCurse. CURSE you never let go.\n\nCURSE and more.',
    translations: {
      en: {
        name: 'CURSE berserker',
        description:
          'Weapon, rare.\n\nYou gain +1.\n\nCurse. CURSE you never let go.\n\nCURSE and more.',
      },
      es: {
        name: 'CURSE berserker es',
        description:
          'Arma, rara.\n\nGanas +1.\n\nMaldición. CURSE nunca la sueltas.\n\nCURSE y más.',
      },
    },
    properties: {
      dice: '1d12',
      attackBonus: 1,
      attunement: true,
      effects: { hpPerLevel: 1 },
      curse: { keeps: ['attunement', 'part'], as: { en: 'Greataxe +1', es: 'Hacha +1' } },
    },
  },
  armor: {
    name: 'CURSE demon armor',
    category: 'armor',
    slot_kind: 'body',
    rarity: 'very_rare',
    description: 'Armor.\n\nCurse. CURSE you cannot doff it.',
    properties: {
      base: 16,
      dexCap: 0,
      acBonus: 1,
      attunement: true,
      curse: { keeps: ['doff'], as: { en: 'Mail +1', es: 'Malla +1' } },
    },
  },
  shield: {
    name: 'TRUTH shield +2',
    category: 'shield',
    slot_kind: 'shield',
    rarity: 'rare',
    properties: { acBonus: 4 },
  },
  mail: {
    name: 'Chain mail',
    category: 'armor',
    slot_kind: 'body',
    properties: { base: 16, dexCap: 0 },
  },
  potion: {
    name: 'TRUTH potion of speed',
    category: 'consumable',
    icon: 'flask-conical',
    rarity: 'very_rare',
    description: 'TRUTH haste.',
  },
  ring: { name: 'Ring', slot_kind: 'ring', properties: { attunement: true } },
} satisfies Record<string, Row>
type Key = keyof typeof items
const seems = { hidden: true, name: 'Odd thing', description: 'It hums.', sealed: true }

describe.each(schemas)('%s what an item hides', (s) => {
  async function scene() {
    const t = await db.table(s)
    const who = t.characters.Bruna!
    await db.system(
      `update ${s}.character_sheets set build = $2, level = 5, max_hp = 44, status = 'complete' where character_id = $1`,
      [who, json({ classKey: 'fighter', baseAbilities: abilities, bonuses: none, features: [] })],
    )
    await db.system(`update ${s}.character_vitals set current_hp = 44 where character_id = $1`, [
      who,
    ])
    await db.asUser(t.dm)
    const ids = {} as Record<Key, string>
    for (const key of Object.keys(items) as Key[]) ids[key] = await db.define(s, t.c, items[key])
    const disguise = async (key: Key, face: Row = {}) => {
      await db.asUser(t.dm)
      return (
        await db.scalar<{ definition_id: string }>(
          `select ${s}.disguise_item($1,$2,$3,$4) result`,
          [t.c, ids[key], json({ ...seems, ...face }), randomUUID()],
        )
      ).definition_id
    }
    /** What the DM does: makes what it seems and gives it. */
    const hand = async (key: Key, face: Row = {}, amount = 1, character = who) => {
      const shown = await disguise(key, face)
      await db.asUser(t.dm)
      return (
        await db.scalar<{ item_id: string }>(`select ${s}.grant_item($1,$2,$3,$4,$5) result`, [
          t.c,
          character,
          shown,
          amount,
          randomUUID(),
        ])
      ).item_id
    }
    return { ...t, who, ids, disguise, hand }
  }
  type Scene = Awaited<ReturnType<typeof scene>>
  const row = async (id: string) =>
    (
      await db.system<{
        revision: number
        equipped_slot: string | null
        quantity: number
        attunement: string | null
        definition_id: string
        name: string
        properties: Row
      }>(
        `select i.revision::int revision, i.equipped_slot, i.quantity, i.attunement, i.definition_id, d.name, d.properties
           from ${s}.inventory_items i join ${s}.item_definitions d on d.id = i.definition_id where i.id = $1`,
        [id],
      )
    )[0]!
  const sheet = async (who: string) =>
    (
      await db.system<{ armor_class: number; max_hp: number }>(
        `select armor_class, max_hp from ${s}.character_sheets where character_id = $1`,
        [who],
      )
    )[0]!
  const act = async <T = Row>(
    user: string,
    sql: string,
    args: (r: number) => unknown[],
    id: string,
  ) => {
    const seen = (await row(id)).revision
    await db.asUser(user)
    return db.scalar<T>(`select ${s}.${sql} result`, args(seen))
  }
  const unveil = (user: string, t: Scene, id: string, step: string) =>
    act(user, 'unveil_item($1,$2,$3,$4,$5)', (r) => [t.c, id, r, step, randomUUID()], id)
  const wear = (user: string, t: Scene, id: string, slot: string) =>
    act(user, 'wear_item($1,$2,$3,$4,$5)', (r) => [t.c, id, r, slot, randomUUID()], id)
  const off = (user: string, t: Scene, id: string) =>
    act(user, 'unequip_item($1,$2,$3,$4)', (r) => [t.c, id, r, randomUUID()], id)
  const attune = (user: string, t: Scene, id: string, step: string) =>
    act(user, 'set_attunement($1,$2,$3,$4,$5)', (r) => [t.c, id, r, step, randomUUID()], id)
  const discard = (user: string, t: Scene, id: string) =>
    act(user, 'remove_item($1,$2,$3,1,$4)', (r) => [t.c, id, r, randomUUID()], id)
  const rest = async (t: Scene) =>
    (
      await db.system<{ e: Row }>(`select ${priv(s)}.rest_apply($1,$2,'short',0,null) e`, [
        t.c,
        t.who,
      ])
    )[0]!.e

  /** Everything the application and the assistants of a person can read of a campaign. */
  const readable = async (t: Scene, user: string) => {
    await db.asUser(user)
    const tables = [
      'item_definitions',
      'inventory_items',
      'inventory_events',
      'character_sheets',
      'trades',
      'trade_offer_items',
    ]
    const calls = [
      `search_campaign_items('${t.c}','',200)`,
      `get_stash('${t.c}')`,
      `get_trade_state('${t.c}',null)`,
      `get_party_sheets('${t.c}')`,
      `get_storefront('${t.c}','${user === t.bruna ? t.who : t.characters.Ilse}')`,
      `news_summary('${t.c}')`,
      `list_my_news('${t.c}',null,50)`,
      `get_rest_state('${t.c}')`,
      `get_item_reveals('${t.c}')`,
      `get_storeroom_notes('${t.c}')`,
      `get_item_values('${t.c}')`,
      `get_campaign_pack_images('${t.c}')`,
      `get_party_overview('${t.c}')`,
      `export_my_data()`,
    ]
    const seen: Record<string, string> = {}
    for (const table of tables) {
      // Every column that the browser may ask for, whatever the application asks today.
      const columns = await db.value<string>(
        `select string_agg(quote_ident(attname), ',') result from pg_attribute
          where attrelid = $1::regclass and attnum > 0 and not attisdropped
            and has_column_privilege('authenticated', attrelid, attnum, 'select')`,
        [`${s}.${table}`],
      )
      await db.asUser(user)
      seen[table] = json((await db.db.query(`select ${columns} from ${s}.${table}`)).rows)
    }
    const missing: string[] = []
    for (const call of calls)
      try {
        seen[call] = json(await db.scalar(`select ${s}.${call} result`))
      } catch (error) {
        missing.push(`${call}: ${(error as Error).message}`)
      }
    return { seen, missing }
  }
  const silent = async (t: Scene, user: string, words: RegExp) => {
    const { seen, missing } = await readable(t, user)
    expect(missing).toEqual([])
    for (const [from, text] of Object.entries(seen))
      expect(text.match(words)?.[0], from).toBeUndefined()
  }

  it('sends the Player what it seems, and nothing else', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    const axe = await t.hand('axe', { name: 'Black axe' })
    await t.hand('shield', { name: 'Old shield', sealed: false })
    const truths = [t.ids.sword, t.ids.axe, t.ids.shield].join('|')
    for (const user of [t.bruna, t.ilse])
      await silent(t, user, new RegExp(`TRUTH|CURSE|Greataxe|${truths}`))
    const mask = await row(sword)
    expect(mask).toMatchObject({
      name: 'Odd thing',
      properties: { dice: '1d8', damageType: 'slashing', unidentified: true },
    })
    expect(mask.properties).not.toHaveProperty('attackBonus')
    // Neither that it asks for an attunement nor that there is a curse.
    expect((await row(axe)).properties).toEqual({ dice: '1d12', unidentified: true })
    await db.asUser(t.dm)
    const notes = await db.scalar<{ layers: Record<string, Row>; values: Row }>(
      `select ${s}.get_storeroom_notes($1) result`,
      [t.c],
    )
    expect(notes.layers[mask.definition_id]).toMatchObject({
      next: t.ids.sword,
      layer: 'identity',
      by_rest: true,
    })
    expect(Object.values(notes.layers).filter((one) => one.layer === 'curse')).toHaveLength(1)
  })

  it('an item without a seal answers as an ordinary one', async () => {
    const t = await scene()
    const plain = await t.hand('shield', { name: 'Shield', sealed: false })
    expect((await row(plain)).properties).toEqual({ acBonus: 2 })
    await expect(unveil(t.bruna, t, plain, 'study')).rejects.toThrow(/Not hidden/)
    await db.asUser(t.dm)
    const common = await db.stack(s, t.c, t.who, t.ids.mail, 1)
    await expect(unveil(t.bruna, t, common, 'study')).rejects.toThrow(/Not hidden/)
    await expect(unveil(t.bruna, t, plain, 'face')).rejects.toThrow(/Not hidden/)
    await expect(unveil(t.bruna, t, common, 'face')).rejects.toThrow(/Not hidden/)
  })

  it('counts only what it seems until it is known', async () => {
    const t = await scene()
    const shield = await t.hand('shield', { name: 'Old shield' })
    await wear(t.bruna, t, shield, 'off_hand')
    expect((await sheet(t.who)).armor_class).toBe(14)
    await unveil(t.dm, t, shield, 'tell')
    expect(await row(shield)).toMatchObject({ name: 'TRUTH shield +2', equipped_slot: 'off_hand' })
    expect((await sheet(t.who)).armor_class).toBe(16)
  })

  it('a rest examines one thing, and is not enough to attune to it too', async () => {
    const t = await scene()
    const axe = await t.hand('axe')
    const sword = await t.hand('sword')
    const ring = await db.stack(s, t.c, t.who, t.ids.ring, 1)
    await attune(t.bruna, t, ring, 'ask')
    await unveil(t.bruna, t, sword, 'study')
    await unveil(t.bruna, t, axe, 'study')
    expect([(await row(ring)).attunement, (await row(sword)).attunement]).toEqual([null, null])
    const effect = await rest(t)
    expect(effect).toMatchObject({ studied_item: axe, studied_found: true })
    expect(await row(axe)).toMatchObject({ name: 'Greataxe +1', attunement: null })
    expect((await row(sword)).name).toBe('Odd thing')
    // The curse stays with the DM: not its name, its text nor that there is one.
    await silent(t, t.bruna, /CURSE|curse|TRUTH/)
    await attune(t.bruna, t, axe, 'ask')
    await rest(t)
    expect(await row(axe)).toMatchObject({ name: 'CURSE berserker', attunement: 'attuned' })
    await wear(t.bruna, t, axe, 'main_hand')
    expect((await sheet(t.who)).max_hp).toBe(49)
  })

  it('a rest that is not enough finds nothing and says so to its Player alone', async () => {
    const t = await scene()
    const sword = await t.hand('sword', { by_rest: false })
    await unveil(t.bruna, t, sword, 'study')
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.request_rest($1,'short',$2) result`, [t.c, randomUUID()])
    const open = await db.value<string>(
      `select id result from ${s}.rest_requests where campaign_id = $1 and status = 'open'`,
      [t.c],
    )
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.resolve_rest_now($1,$2) result`, [t.c, open])
    expect(await row(sword)).toMatchObject({ name: 'Odd thing', attunement: null })
    const told = async (user: string) => {
      await db.asUser(user)
      const state = await db.scalar<{ participants: { id: string; effect: Row | null }[] }>(
        `select ${s}.get_rest_state($1) result`,
        [t.c],
      )
      expect(json(state)).not.toMatch(/studied_|TRUTH/)
      return state.participants.find((one) => one.id === t.who)!.effect?.studied
    }
    expect(await told(t.bruna)).toEqual({
      was: { name: 'Odd thing', translations: null },
      found: false,
    })
    expect(await told(t.ilse)).toBeUndefined()
  })

  it('a sip tells a potion and does not spend it', async () => {
    const t = await scene()
    const potion = await t.hand('potion', {}, 3)
    await unveil(t.bruna, t, potion, 'sip')
    expect(await row(potion)).toMatchObject({ name: 'TRUTH potion of speed', quantity: 3 })
    const sword = await t.hand('sword')
    await expect(unveil(t.bruna, t, sword, 'sip')).rejects.toThrow(/Not a potion/)
    const sealed = await t.hand('potion', { by_rest: false })
    await expect(unveil(t.bruna, t, sealed, 'sip')).rejects.toThrow(/Nothing found/)
  })

  it('the past keeps what was known, and the moment is told once to its Player', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    const mask = (await row(sword)).definition_id
    await unveil(t.dm, t, sword, 'tell')
    await db.asUser(t.bruna)
    const known = await db.db.query<{ id: string; name: string }>(
      `select id, name from ${s}.item_definitions`,
    )
    expect(known.rows.find((one) => one.id === mask)?.name).toBe('Odd thing')
    const reveals = () =>
      db.scalar<{ id: string; item_id: string; was: Row; now_id: string }[]>(
        `select ${s}.get_item_reveals($1) result`,
        [t.c],
      )
    const [moment] = await reveals()
    expect(moment).toMatchObject({
      item_id: sword,
      was: { name: 'Odd thing' },
      now_id: t.ids.sword,
    })
    await db.asUser(t.ilse)
    expect(await reveals()).toEqual([])
    expect(await db.scalar(`select ${s}.see_item_reveals($1,$2) result`, [t.c, [moment!.id]])).toBe(
      0,
    )
    await silent(t, t.ilse, /TRUTH|Odd/)
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.see_item_reveals($1,$2) result`, [t.c, [moment!.id]])
    expect(await reveals()).toEqual([])
    // The news of the row names nothing: a locked phone prints it.
    const [news] = await db.system<Row>(
      `select kind, payload from ${priv(s)}.player_news where campaign_id = $1 and kind = 'item_revealed'`,
      [t.c],
    )
    expect(news).toEqual({ kind: 'item_revealed', payload: {} })
  })

  it('of two equal ones, one may be known and the other not', async () => {
    const t = await scene()
    const first = await t.hand('sword')
    const second = await t.hand('sword')
    expect((await row(first)).definition_id).not.toBe((await row(second)).definition_id)
    await unveil(t.dm, t, first, 'tell')
    expect((await row(second)).name).toBe('Odd thing')
  })

  it('goes to another Player and to the stash as it seems', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    await db.asUser(t.bruna)
    await db.rpc.leave(s, t.c, t.who, [{ item_id: sword, quantity: 1 }])
    await silent(t, t.ilse, /TRUTH/)
    const lot = (await db.lotsOf(s, t.c))[0]!.id
    await db.asUser(t.ilse)
    await db.rpc.take(s, t.c, t.characters.Ilse!, [{ lot_id: lot, quantity: 1 }])
    const [hers] = await db.satchel(s, t.characters.Ilse!)
    expect((await row(hers!.id)).name).toBe('Odd thing')
    await unveil(t.dm, t, hers!.id, 'tell')
    await silent(t, t.bruna, /TRUTH/)
  })

  it('a curse tells itself when it begins to act, and then it holds by every way', async () => {
    const t = await scene()
    const axe = await t.hand('axe', { hidden: false })
    expect((await row(axe)).name).toBe('Greataxe +1')
    await silent(t, t.bruna, /CURSE|curse/)
    await wear(t.bruna, t, axe, 'main_hand')
    await off(t.bruna, t, axe)
    await attune(t.dm, t, axe, 'finish')
    expect((await row(axe)).name).toBe('CURSE berserker')
    for (const attempt of [
      () => attune(t.bruna, t, axe, 'end'),
      () => discard(t.bruna, t, axe),
      async () => {
        await db.asUser(t.bruna)
        await db.rpc.leave(s, t.c, t.who, [{ item_id: axe, quantity: 1 }])
      },
      async () => {
        await db.asUser(t.bruna)
        await db.rpc.allOf(s, t.c, t.who)
      },
    ])
      await expect(attempt()).rejects.toThrow(/Cursed|Forbidden/)
    // It may be put on and taken off: this one only asks to be kept.
    await wear(t.bruna, t, axe, 'main_hand')
    await off(t.bruna, t, axe)
    await expect(unveil(t.bruna, t, axe, 'lift')).rejects.toThrow(/Forbidden/)
    await unveil(t.dm, t, axe, 'lift')
    expect(await row(axe)).toMatchObject({ attunement: null, name: 'CURSE berserker' })
    await discard(t.bruna, t, axe)
  })

  it('an armour that cannot be taken off says so as it is put on, and nothing takes its place', async () => {
    const t = await scene()
    const armor = await t.hand('armor')
    const mail = await db.stack(s, t.c, t.who, t.ids.mail, 1)
    const worn = await wear(t.bruna, t, armor, 'body')
    expect(worn).toMatchObject({ item_id: armor, revision: (await row(armor)).revision })
    expect(await row(armor)).toMatchObject({ name: 'CURSE demon armor', equipped_slot: 'body' })
    await expect(off(t.bruna, t, armor)).rejects.toThrow(/Cursed/)
    await expect(wear(t.bruna, t, mail, 'body')).rejects.toThrow(/Cursed/)
    await expect(discard(t.bruna, t, armor)).rejects.toThrow(/Cursed/)
    expect(await row(armor)).toMatchObject({ equipped_slot: 'body', quantity: 1 })
    await unveil(t.dm, t, armor, 'lift')
    expect((await row(armor)).equipped_slot).toBeNull()
    await wear(t.bruna, t, mail, 'body')
  })

  it('a curse that the DM keeps holds all the same, and the refusal tells it', async () => {
    const t = await scene()
    const axe = await t.hand('axe', { hidden: false, curse: 'dm' })
    await attune(t.dm, t, axe, 'finish')
    expect((await row(axe)).name).toBe('Greataxe +1')
    await silent(t, t.bruna, /CURSE|curse/)
    await expect(attune(t.bruna, t, axe, 'end')).rejects.toThrow(/Cursed/)
    expect((await row(axe)).name).toBe('Greataxe +1')
    await expect(unveil(t.ilse, t, axe, 'face')).rejects.toThrow(/Forbidden/)
    await unveil(t.bruna, t, axe, 'face')
    expect(await row(axe)).toMatchObject({ name: 'CURSE berserker', attunement: 'attuned' })
  })

  it('hides something given already, and its Player is not made to forget', async () => {
    const t = await scene()
    const sword = await db.stack(s, t.c, t.who, t.ids.sword, 1, { equipped_slot: 'main_hand' })
    const hide = (user: string, face: Row) =>
      act(
        user,
        'hide_item($1,$2,$3,$4,$5)',
        (r) => [t.c, sword, r, json(face), randomUUID()],
        sword,
      )
    await expect(hide(t.bruna, seems)).rejects.toThrow(/Forbidden/)
    await hide(t.dm, seems)
    expect(await row(sword)).toMatchObject({ name: 'Odd thing', equipped_slot: 'main_hand' })
    await hide(t.dm, { ...seems, name: 'Odder thing' })
    expect((await row(sword)).name).toBe('Odder thing')
    await unveil(t.dm, t, sword, 'tell')
    // What was hidden is a copy: the one that its Player had known stays as it was, whatever the DM writes on the copy.
    const now = await row(sword)
    expect(now).toMatchObject({ name: 'TRUTH sword +1', equipped_slot: 'main_hand' })
    expect(now.definition_id).not.toBe(t.ids.sword)
  })

  it('what is written of an item after hiding it reaches nobody, and hiding a curse is not seen', async () => {
    const t = await scene()
    const ring = await db.stack(s, t.c, t.who, t.ids.ring, 1)
    await attune(t.dm, t, ring, 'finish')
    const hide = (face: Row) =>
      act(t.dm, 'hide_item($1,$2,$3,$4,$5)', (r) => [t.c, ring, r, json(face), randomUUID()], ring)
    // It has no curse to hide: nothing is hidden, and no copy is left behind.
    const count = () =>
      db.value<number>(
        `select count(*)::int result from ${s}.item_definitions where campaign_id = $1`,
        [t.c],
      )
    const before = await count()
    await expect(hide({ hidden: false, curse: 'acts' })).rejects.toThrow(/Invalid request/)
    expect(await count()).toBe(before)
    await hide(seems)
    const truth = await db.value<string>(
      `select next_id result from ${priv(s)}.item_layers where shown_id = $1`,
      [(await row(ring)).definition_id],
    )
    await db.system(
      `update ${s}.item_definitions set properties = properties || '{"curse":{"keeps":["attunement"]}}',
         description = 'Curse. CURSE of the ring.' where id = $1`,
      [truth],
    )
    await silent(t, t.bruna, /CURSE|"curse"/)
    // Only the curse hidden: who is attuned to what it seems still is.
    const axe = await db.stack(s, t.c, t.who, t.ids.axe, 1)
    await attune(t.dm, t, axe, 'finish')
    const hit = (await sheet(t.who)).max_hp
    await act(
      t.dm,
      'hide_item($1,$2,$3,$4,$5)',
      (r) => [t.c, axe, r, json({ hidden: false, curse: 'dm' }), randomUUID()],
      axe,
    )
    expect(await row(axe)).toMatchObject({ name: 'Greataxe +1', attunement: 'attuned' })
    expect((await sheet(t.who)).max_hp).toBe(hit)
  })

  it('nothing that a Player reads tells what hides something from what does not', async () => {
    const t = await scene()
    await db.system(`update ${s}.item_definitions set basic_key = 'shield-2' where id = $1`, [
      t.ids.shield,
    ])
    await db.asUser(t.dm)
    const plain = await db.define(s, t.c, {
      name: 'Plain shield',
      category: 'shield',
      slot_kind: 'shield',
      icon: 'shield',
      properties: { acBonus: 2, looks: 'shield' },
    })
    const found = async () => {
      await db.asUser(t.bruna)
      return (
        await db.scalar<{ name: string }[]>(`select ${s}.search_campaign_items($1,'',200) result`, [
          t.c,
        ])
      ).map((one) => one.name)
    }
    const before = await found()
    expect(before).toEqual(['TRUTH shield +2'])
    await db.asUser(t.dm)
    const hers = await db.stack(s, t.c, t.who, plain, 1)
    const face = { name: 'Shield', description: '', sealed: false, looks: 'shield', value_gp: 10 }
    const mask = await t.hand('shield', face)
    const cursed = await t.hand('axe', { hidden: false })
    // What the rules know stays in the list, hidden or not: what left it would be the answer.
    expect(await found()).toEqual(['Greataxe +1', 'Plain shield', 'Shield', ...before])
    const columns = await db.value<string>(
      `select string_agg(quote_ident(attname), ',') result from pg_attribute
        where attrelid = '${s}.item_definitions'::regclass and attnum > 0 and not attisdropped
          and has_column_privilege('authenticated', attrelid, attnum, 'select')`,
      [],
    )
    const read = async (stack: string) => {
      const { definition_id: id } = await row(stack)
      await db.asUser(t.bruna)
      return (
        await db.db.query<Row>(`select ${columns} from ${s}.item_definitions where id = $1`, [id])
      ).rows[0]!
    }
    const [ordinary, hides, curse] = [await read(hers), await read(mask), await read(cursed)]
    const told = ({ properties, ...one }: Row) => ({
      empty: Object.keys(one).filter((key) => one[key] === null),
      origin: one.origin,
      by: one.created_by,
      properties: Object.keys(properties as Row).sort(),
    })
    expect(told(hides)).toEqual(told(ordinary))
    expect(told(curse)).toMatchObject({ origin: 'dm', by: t.dm })
    const answers = async (user: string, character: string, id: string) => {
      await db.asUser(user)
      return db
        .scalar(`select ${s}.grant_item($1,$2,$3,1,$4) result`, [t.c, character, id, randomUUID()])
        .then(
          () => 'given',
          (error: Error) => error.message,
        )
    }
    for (const stack of [mask, cursed]) {
      const { definition_id: id } = await row(stack)
      expect(await answers(t.bruna, t.who, id)).toBe(await answers(t.bruna, t.who, plain))
      expect(await answers(t.ilse, t.characters.Ilse!, id)).toBe(
        await answers(t.ilse, t.characters.Ilse!, plain),
      )
      for (const step of ['study', 'sip', 'face'])
        expect(
          await unveil(t.bruna, t, stack, step).catch((error: Error) => error.message),
          step,
        ).toBe(await unveil(t.bruna, t, hers, step).catch((error: Error) => error.message))
    }
  })

  it('cuts the curse out of a text with format, and refuses one that names it elsewhere', async () => {
    const t = await scene()
    const cursed = (description: string, name = 'Goggles') =>
      db.define(s, t.c, {
        name,
        description,
        slot_kind: 'head',
        properties: { curse: { keeps: ['doff'] } },
      })
    const shown = async (id: string) => {
      await db.asUser(t.dm)
      const { definition_id } = await db.scalar<{ definition_id: string }>(
        `select ${s}.disguise_item($1,$2,$3,$4) result`,
        [t.c, id, json({ hidden: false }), randomUUID()],
      )
      return db.value<string>(
        `select description result from ${s}.item_definitions where id = $1`,
        [definition_id],
      )
    }
    for (const mark of ['Curse.', '**Curse.**', '***Maldición:***', '### Cursed.', '> Maldito.']) {
      await db.asUser(t.dm)
      expect(
        await shown(await cursed(`You see far.\n\n${mark} They burn.\n\nFor ever.`)),
        mark,
      ).toBe('You see far.')
    }
    for (const [text, name] of [
      ['These cursed goggles burn.', undefined],
      ['You see far.\n\nThe Curse of sight: they burn.', undefined],
      ['You see far.\n\nCurse. They burn.', 'Gafas malditas'],
    ] as const) {
      await db.asUser(t.dm)
      const id = await cursed(text, name)
      await expect(shown(id), text).rejects.toThrow(/Curse in text/)
    }
  })

  it('a picture names nothing that is hidden, and hiding only a curse leaves it', async () => {
    const t = await scene()
    const picture = `${s}/${t.c}/${t.ids.axe}/x.webp`
    await db.system(`update ${s}.item_definitions set image_path = $2 where id = $1`, [
      t.ids.axe,
      picture,
    ])
    const image = async (stack: string) =>
      db.value<string | null>(
        `select d.image_path result from ${s}.item_definitions d join ${s}.inventory_items i on i.definition_id = d.id where i.id = $1`,
        [stack],
      )
    // Its path has the id of the item that it was uploaded for: what seems another one goes without it until it is told.
    const given = await t.hand('axe', { name: 'Old axe' })
    expect(await image(given)).toBeNull()
    await unveil(t.dm, t, given, 'tell')
    expect((await row(given)).name).toBe('Greataxe +1')
    expect(await image(given)).toBeNull()
    await silent(t, t.bruna, new RegExp(t.ids.axe))
    await unveil(t.dm, t, given, 'tell')
    expect(await image(given)).toBe(picture)
    // Known before, its Player has seen that picture already.
    const known = await db.stack(s, t.c, t.who, t.ids.axe, 1)
    await act(
      t.dm,
      'hide_item($1,$2,$3,$4,$5)',
      (r) => [t.c, known, r, json({ hidden: false, curse: 'dm' }), randomUUID()],
      known,
    )
    expect((await row(known)).name).toBe('Greataxe +1')
    expect(await image(known)).toBe(picture)
    await db.asUser(t.bruna)
    await expect(db.db.query(`select created_at from ${s}.item_definitions`)).rejects.toThrow(
      /permission denied/,
    )
  })

  it('another unit, told or cursed, says nothing of one that hides something', async () => {
    const t = await scene()
    const first = await t.hand('armor')
    const second = await t.hand('armor', { name: 'Old mail' })
    await wear(t.bruna, t, first, 'body')
    expect((await row(first)).name).toBe('CURSE demon armor')
    await expect(unveil(t.bruna, t, second, 'face')).rejects.toThrow(/Not hidden/)
    expect((await row(second)).name).toBe('Old mail')
  })

  it('who cannot part with something that asks for no attunement cannot take it off either', async () => {
    const t = await scene()
    const band = await db.define(s, t.c, {
      name: 'Band',
      slot_kind: 'ring',
      properties: { curse: { keeps: ['part'] } },
    })
    const ring = await db.stack(s, t.c, t.who, band, 1)
    await wear(t.bruna, t, ring, 'ring_1')
    await expect(off(t.bruna, t, ring)).rejects.toThrow(/Cursed/)
    await expect(discard(t.bruna, t, ring)).rejects.toThrow(/Cursed/)
    await unveil(t.dm, t, ring, 'lift')
    await discard(t.bruna, t, ring)
  })

  it('what an item seems is not changed as an item, and a merged one still hides', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    const mask = (await row(sword)).definition_id
    await db.asUser(t.dm)
    await expect(
      db.scalar(`select ${s}.save_item_definition($1,$2,1,$3,$4) result`, [
        t.c,
        mask,
        json({ name: 'Changed', category: 'weapon' }),
        randomUUID(),
      ]),
    ).rejects.toThrow(/Already hidden/)
    const merge = async (from: string, to: string) => {
      const revisions = await db.system<{ id: string; revision: number }>(
        `select id, revision::int revision from ${s}.item_definitions where id = any($1)`,
        [[from, to]],
      )
      const at = (id: string) => revisions.find((one) => one.id === id)!.revision
      await db.asUser(t.dm)
      return db.scalar(`select ${s}.merge_item_definitions($1,$2,$3,$4,$5,$6) result`, [
        t.c,
        from,
        to,
        at(from),
        at(to),
        randomUUID(),
      ])
    }
    await expect(merge(mask, t.ids.mail)).rejects.toThrow(/Already hidden/)
    await expect(merge(t.ids.mail, mask)).rejects.toThrow(/Already hidden/)
    const better = await db.define(s, t.c, { ...items.sword, name: 'TRUTH sword, kept' })
    await merge(t.ids.sword, better)
    await silent(t, t.bruna, /TRUTH/)
    await unveil(t.dm, t, sword, 'tell')
    expect(await row(sword)).toMatchObject({ name: 'TRUTH sword, kept', definition_id: better })
  })

  it('the storeroom remembers what it seems, and its search leaves the faces out', async () => {
    const t = await scene()
    await t.hand('sword', { name: 'Blunt blade' })
    const found = async (user: string) => {
      await db.asUser(user)
      return (
        await db.scalar<{ name: string }[]>(`select ${s}.search_campaign_items($1,'',200) result`, [
          t.c,
        ])
      ).map((one) => one.name)
    }
    expect(await found(t.dm)).toContain('TRUTH sword +1')
    expect(await found(t.dm)).not.toContain('Blunt blade')
    expect(await found(t.bruna)).toEqual(['Blunt blade'])
    await db.asUser(t.dm)
    const face = async () =>
      (
        await db.scalar<{ faces: Record<string, Row> }>(
          `select ${s}.get_storeroom_notes($1) result`,
          [t.c],
        )
      ).faces[t.ids.sword]
    expect(await face()).toMatchObject({ name: 'Blunt blade', sealed: true, curse: 'acts' })
    await db.scalar(`select ${s}.save_item_face($1,$2,null) result`, [t.c, t.ids.sword])
    expect(await face()).toBeUndefined()
  })

  it('what has a curse in the rules is never in the Players’ search nor theirs to add', async () => {
    const t = await scene()
    await db.system(`update ${s}.item_definitions set basic_key = 'plain-rope' where id = $1`, [
      t.ids.mail,
    ])
    await db.system(`update ${s}.item_definitions set basic_key = 'berserker-axe' where id = $1`, [
      t.ids.axe,
    ])
    await db.asUser(t.bruna)
    const names = (
      await db.scalar<{ name: string }[]>(`select ${s}.search_campaign_items($1,'',200) result`, [
        t.c,
      ])
    ).map((one) => one.name)
    expect(names).toEqual(['Chain mail'])
    await expect(
      db.scalar(`select ${s}.grant_item($1,$2,$3,1,$4) result`, [
        t.c,
        t.who,
        t.ids.axe,
        randomUUID(),
      ]),
    ).rejects.toThrow(/Item unavailable/)
  })

  it('no shop buys what nobody knows what it is, and the DM hears of what was sold by mistake', async () => {
    const t = await scene()
    await db.named(s, t.dm, `olga_${randomUUID().slice(0, 8)}`)
    await db.asUser(t.dm)
    await db
      .scalar(`select ${s}.set_player_modules($1, array['party','inventory','shops']) result`, [
        t.c,
      ])
      .catch(() => null)
    const shop = await db.scalar(`select ${s}.save_shop($1,null,null,$2,$3) result`, [
      t.c,
      json({ name: 'Market', visibility: 'party', mode: 'auto', resale_percent: 50 }),
      randomUUID(),
    ])
    const sealed = await t.hand('sword')
    const plain = await t.hand('shield', { name: 'Shield', sealed: false, value_gp: 10 })
    const sell = async (id: string) => {
      const { definition_id } = await row(id)
      await db.asUser(t.bruna)
      return db.scalar(`select ${s}.sell_to_shop($1,$2,$3,$4,'',$5) result`, [
        t.c,
        shop,
        t.who,
        json([{ definition_id, quantity: 1 }]),
        randomUUID(),
      ])
    }
    // On sale as it seems: the DM reads what it is, and who buys does not.
    const face = await t.disguise('axe', { hidden: false })
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.save_listing($1,$2,null,null,$3,$4) result`, [
      t.c,
      shop,
      json({ definition_id: face, price: 5, stock: 1, visibility: 'shop', access: [] }),
      randomUUID(),
    ])
    const admin = await db.scalar<{ items: (Row & { id: string; hides?: Row })[] }>(
      `select ${s}.get_shop_admin($1) result`,
      [t.c],
    )
    expect(admin.items.find((one) => one.id === face)?.hides).toMatchObject({
      name: 'CURSE berserker',
    })
    expect(admin.items.find((one) => one.id === t.ids.axe)).not.toHaveProperty('hides')
    await silent(t, t.bruna, /CURSE|curse/)
    await db.asUser(t.bruna)
    await expect(db.scalar(`select ${s}.get_shop_admin($1) result`, [t.c])).rejects.toThrow(
      /Forbidden/,
    )
    await expect(sell(sealed)).rejects.toThrow(/Unidentified/)
    await sell(plain)
    await db.asUser(t.dm)
    const { sold } = await db.scalar<{ sold: Row[] }>(
      `select ${s}.get_storeroom_notes($1) result`,
      [t.c],
    )
    expect(sold).toMatchObject([{ character_id: t.who }])
  })

  /** Bruna and Ilse with a trade open. */
  const table = async (t: Scene) => {
    await db.asUser(t.bruna)
    const trade = await db.scalar<{ trade_id: string }>(
      `select ${s}.invite_trade($1,$2,$3,$4) result`,
      [t.c, t.who, t.characters.Ilse!, randomUUID()],
    )
    await db.asUser(t.ilse)
    await db.scalar(`select ${s}.respond_trade_invite($1,$2,true,$3) result`, [
      t.c,
      trade.trade_id,
      randomUUID(),
    ])
    const revision = () =>
      db.value<number>(`select revision::int result from ${s}.trades where id = $1`, [
        trade.trade_id,
      ])
    const offer = async (user: string, who: string, lines: Row[], gold = 0) => {
      const seen = await revision()
      await db.asUser(user)
      return db.scalar(`select ${s}.set_trade_offer($1,$2,$3,$4,$5,$6,$7) result`, [
        t.c,
        trade.trade_id,
        who,
        seen,
        json(lines),
        gold,
        randomUUID(),
      ])
    }
    const confirm = async (user: string, who: string) => {
      const seen = await revision()
      await db.asUser(user)
      return db.scalar<{ status: string }>(`select ${s}.confirm_trade($1,$2,$3,$4,$5) result`, [
        t.c,
        trade.trade_id,
        who,
        seen,
        randomUUID(),
      ])
    }
    return { revision, offer, confirm }
  }

  it('who accepted to pay for something that is hidden afterwards looks again', async () => {
    const t = await scene()
    const ilse = t.characters.Ilse!
    const sword = await db.stack(s, t.c, t.who, t.ids.sword, 1)
    await db.award(s, t, ilse, 500)
    const had = await db.purse(s, ilse)
    const { offer, confirm } = await table(t)
    await offer(t.bruna, t.who, [{ item_id: sword, quantity: 1 }])
    await offer(t.ilse, ilse, [], 500)
    await confirm(t.ilse, ilse)
    await act(
      t.dm,
      'hide_item($1,$2,$3,$4,$5)',
      (r) => [t.c, sword, r, json(seems), randomUUID()],
      sword,
    )
    expect(await confirm(t.bruna, t.who)).toMatchObject({ status: 'open' })
    expect(await db.purse(s, ilse)).toBe(had)
  })

  it('nobody else hears of a curse at the table, and a spare unit may be given', async () => {
    const t = await scene()
    const ilse = t.characters.Ilse!
    const axe = await t.hand('axe', { hidden: false, curse: 'dm' }, 2)
    const { offer, confirm, revision } = await table(t)
    await offer(t.bruna, t.who, [{ item_id: axe, quantity: 2 }])
    const offered = await revision()
    await attune(t.dm, t, axe, 'finish')
    expect(await revision()).toBe(offered + 1)
    await expect(confirm(t.ilse, ilse)).rejects.toThrow(/Empty trade/)
    await expect(offer(t.bruna, t.who, [{ item_id: axe, quantity: 2 }])).rejects.toThrow(/Cursed/)
    await offer(t.bruna, t.who, [{ item_id: axe, quantity: 1 }])
    await confirm(t.ilse, ilse)
    expect(await confirm(t.bruna, t.who)).toMatchObject({ status: 'completed' })
    expect(await row(axe)).toMatchObject({ quantity: 1, attunement: 'attuned' })
  })

  it('what its owner threw away while a spare was on the table is not called a curse', async () => {
    const t = await scene()
    const axe = await t.hand('axe', { hidden: false, curse: 'dm' }, 2)
    await attune(t.dm, t, axe, 'finish')
    const { offer, confirm } = await table(t)
    await offer(t.bruna, t.who, [{ item_id: axe, quantity: 1 }])
    await confirm(t.bruna, t.who)
    await discard(t.bruna, t, axe)
    await expect(confirm(t.ilse, t.characters.Ilse!)).rejects.toThrow(/Insufficient quantity/)
  })

  it('an item that is told goes off the table', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    const { offer, revision } = await table(t)
    await offer(t.bruna, t.who, [{ item_id: sword, quantity: 1 }])
    await silent(t, t.ilse, /TRUTH/)
    const offered = await revision()
    await unveil(t.dm, t, sword, 'tell')
    expect(await revision()).toBe(offered + 1)
    await silent(t, t.ilse, /TRUTH/)
    await db.asUser(t.ilse)
    const state = await db.scalar<{ trade: { partner: { items: Row[] } } }>(
      `select ${s}.get_trade_state($1,null) result`,
      [t.c],
    )
    expect(state.trade.partner.items).toEqual([])
  })

  it('nobody else calls any of it', async () => {
    const t = await scene()
    const sword = await t.hand('sword')
    const other = await db.table(s)
    const face = json(seems)
    const calls: [string, unknown[]][] = [
      [`disguise_item($1,$2,$3,$4)`, [t.c, t.ids.sword, face, randomUUID()]],
      [`save_item_face($1,$2,$3)`, [t.c, t.ids.sword, face]],
      [`hide_item($1,$2,0,$3,$4)`, [t.c, sword, face, randomUUID()]],
      [`unveil_item($1,$2,0,'tell',$3)`, [t.c, sword, randomUUID()]],
    ]
    for (const user of [t.outsider, t.ilse, t.bruna, other.dm])
      for (const [call, args] of calls) {
        await db.asUser(user)
        await expect(db.scalar(`select ${s}.${call} result`, args), call).rejects.toThrow(
          /Forbidden/,
        )
      }
    for (const user of [t.outsider, other.dm])
      for (const call of ['get_storeroom_notes($1)', 'get_item_reveals($1)']) {
        await db.asUser(user)
        await expect(db.scalar(`select ${s}.${call} result`, [t.c]), call).rejects.toThrow(
          /Forbidden/,
        )
      }
    await db.asUser(t.bruna)
    expect(await db.scalar(`select ${s}.get_storeroom_notes($1) result`, [t.c])).toBeNull()
    for (const table of ['item_layers', 'item_faces', 'item_past', 'item_reveals'])
      await expect(db.db.query(`select * from ${priv(s)}.${table}`), table).rejects.toThrow(
        /permission denied/,
      )
    await db.asRole('anon')
    for (const [call, args] of [
      ...calls,
      ['get_storeroom_notes($1)', [t.c]],
      ['get_item_reveals($1)', [t.c]],
      ['see_item_reveals($1,$2)', [t.c, [sword]]],
    ] as [string, unknown[]][])
      await expect(db.scalar(`select ${s}.${call} result`, args), call).rejects.toThrow(
        /permission denied/,
      )
  })

  it('refuses a face or a curse that is not one', async () => {
    const t = await scene()
    for (const face of [
      { hidden: true, name: '' },
      { ...seems, curse: 'never' },
      { ...seems, looks: '../x' },
      { ...seems, extra: 1 },
      { ...seems, sealed: 'yes' },
    ]) {
      await db.asUser(t.dm)
      await expect(
        db.scalar(`select ${s}.disguise_item($1,$2,$3,$4) result`, [
          t.c,
          t.ids.sword,
          json(face),
          randomUUID(),
        ]),
        json(face),
      ).rejects.toThrow(/Invalid request/)
    }
    for (const curse of [
      { keeps: ['soul'] },
      { keeps: 'part' },
      { as: { fr: 'x' } },
      { more: 1 },
      1,
    ])
      await expect(
        db.define(s, t.c, { name: 'X', properties: { curse } }),
        json(curse),
      ).rejects.toThrow(/Invalid request/)
    await expect(db.define(s, t.c, { name: 'X', properties: { looks: '../x' } })).rejects.toThrow(
      /Invalid request/,
    )
    // Nobody writes the seal by hand; whose picture it has, whoever writes an item.
    const id = await db.define(s, t.c, {
      name: 'X',
      properties: { unidentified: true, looks: 'longsword' },
    })
    expect(
      await db.value(`select properties result from ${s}.item_definitions where id = $1`, [id]),
    ).toEqual({ looks: 'longsword' })
  })
})
