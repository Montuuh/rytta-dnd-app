import { afterAll, beforeAll, expect, it } from 'vitest'
import catalogue from '../fixtures/srd/items/basic-items.json' with { type: 'json' }
import magic from '../fixtures/srd/items/magic-items.json' with { type: 'json' }
import { json, openStash, priv, type StashDb } from './stash-fixture.ts'

// The rules of the sheet, read at run time: the type check of the tests does not follow the app's modules.
type Definition = {
  id: string
  name: string
  category: string
  slot_kind: string
  properties: { attunement?: boolean; bases?: string[] }
}
type Stack = {
  id: string
  definition_id: string
  quantity: number
  equipped_slot: string | null
  attunement: string | null
}
const { wornNumbers } = (await import(
  '@/features/characters/domain/equipment-numbers' as string
)) as {
  wornNumbers: (
    wearer: object,
    stacks: Stack[],
    definitions: Map<string, Definition>,
  ) => { ac: { total: number }; hp: number }
}
const { emptyBuild } = (await import('@/features/characters/domain/rules' as string)) as {
  emptyBuild: () => object
}
type Basic = Omit<Definition, 'id' | 'name'> & { key: string; name: { en: string } }
const { basesOf, composeItem } = (await import(
  '@/features/inventory/domain/compose' as string
)) as {
  basesOf: (generic: object, items: Basic[]) => Basic[]
  composeItem: (generic: object, base: Basic, language: 'en') => Omit<Definition, 'id'>
}
const { slotsFor } = (await import('@/features/inventory/domain/equipment' as string)) as {
  slotsFor: (kind: string) => string[]
}

// RYT-290: armour class and hit points are reckoned twice, by the database that keeps them and by the sheet
// that explains them. With the real items of the rules on, both must say the same.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
  await db.open()
}, 300_000)
afterAll(() => db.db.close())

/** The same outfits in every run. */
function dice(seed: number) {
  let state = seed
  return (sides: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return Math.floor((state / 0x7fffffff) * sides) % sides
  }
}
const items = catalogue.items as unknown as Basic[]
const wearable = (index: Pick<Definition, 'slot_kind' | 'properties'>) =>
  index.slot_kind !== 'none' || Boolean(index.properties.attunement)
const pool = [
  ...items.filter(wearable).map((item) => ({ ...item, name: item.name.en })),
  ...(magic.entries as unknown as { name_en: string; data: { index: Definition } }[])
    .flatMap(({ name_en, data: { index } }) => {
      const generic = { ...index, name: name_en, description: '', value_gp: null, weight_tenths: 0 }
      const bases = basesOf(generic, items)
      return bases.length > 0
        ? bases.slice(0, 3).map((base) => composeItem(generic, base, 'en'))
        : [generic]
    })
    .filter(wearable),
].map(({ name, category, slot_kind, properties }) => ({ name, category, slot_kind, properties }))

it.each(['public', 'pre'] as const)(
  '%s and the sheet reckon the same',
  async (s) => {
    const roll = dice(s === 'public' ? 20270101 : 290)
    const pick = <T>(list: readonly T[]) => list[roll(list.length)]!
    const t = await db.table(s)
    const who = t.characters.Bruna!
    await db.system(
      `insert into ${s}.item_definitions(campaign_id, name, category, slot_kind, properties, icon, rarity, origin)
     select $1, i ->> 'name', i ->> 'category', i ->> 'slot_kind', i -> 'properties', 'gem', 'common', 'srd'
       from jsonb_array_elements($2::jsonb) i`,
      [t.c, json(pool)],
    )
    const store = await db.system<Definition>(
      `select id, name, category, slot_kind, properties, 0 weight_lb, 0 weight_tenths from ${s}.item_definitions
      where campaign_id = $1 and icon = 'gem' order by name, id`,
      [t.c],
    )
    expect(store.length).toBeGreaterThan(200)
    const definitions = new Map(store.map((item) => [item.id, item]))
    const wrong: unknown[] = []
    let magicOn = 0
    let twins = 0
    for (let round = 0; round < 150; round++) {
      const level = 1 + roll(20)
      const ability = () => 6 + roll(13)
      const build = {
        ...emptyBuild(),
        classKey: pick(['fighter', 'wizard', 'monk', 'barbarian', 'rogue', 'cleric', 'sorcerer']),
        subclassKey: pick(['', 'draconic']),
        training: pick([undefined, { shield: true }, { shield: false }]),
        baseAbilities: {
          str: ability(),
          dex: ability(),
          con: ability(),
          int: ability(),
          wis: ability(),
          cha: ability(),
        },
      }
      const taken = new Set<string>()
      const stacks: Stack[] = []
      let attuned = 0
      for (let tries = 0; tries < 12; tries++) {
        const again = stacks.find((stack) => stack.equipped_slot === 'ring_1' && roll(2))
        const item = again ? definitions.get(again.definition_id)! : pick(store)
        // Sometimes the same ring twice: one attunement is for one of them.
        const twin = stacks.find((stack) => stack.definition_id === item.id)
        if (twin && item.slot_kind !== 'ring') continue
        const slot = pick(
          slotsFor(item.slot_kind)
            .filter((one) => !taken.has(one))
            .concat([]),
        )
        const hands = item.slot_kind === 'two_hands' ? ['main_hand', 'off_hand'] : [slot]
        if (item.slot_kind !== 'none' && (!slot || hands.some((one) => one && taken.has(one))))
          continue
        for (const one of hands) if (one) taken.add(one)
        const mark =
          item.properties.attunement && !twin && attuned < 3 && roll(3) > 0
            ? 'attuned'
            : item.properties.attunement && !twin && roll(2)
              ? 'pending'
              : null
        if (mark === 'attuned') attuned++
        if (twin) twins++
        stacks.push({
          id: `${round}-${tries}`,
          definition_id: item.id,
          quantity: 1,
          equipped_slot: item.slot_kind === 'none' ? null : (slot ?? null),
          attunement: mark,
        })
      }
      magicOn += attuned
      const own = 10 + level * 6
      await db.system(`delete from ${s}.inventory_items where character_id = $1`, [who])
      await db.system(
        `update ${s}.character_sheets set build = $2, level = $3, max_hp = $4, equipment_hp = 0, armor_class = 0,
         status = 'complete' where character_id = $1`,
        [who, json(build), level, own],
      )
      await db.system(
        `insert into ${s}.inventory_items(campaign_id, character_id, definition_id, quantity, equipped_slot, attunement, source)
       select $1, $2, (i ->> 'definition_id')::uuid, 1, i ->> 'equipped_slot', i ->> 'attunement', 'dm'
         from jsonb_array_elements($3::jsonb) i`,
        [t.c, who, json(stacks)],
      )
      await db.system(`select ${priv(s)}.recompute_worn($1,$2,false)`, [t.c, who])
      const [kept] = await db.system<{ armor_class: number; max_hp: number; equipment_hp: number }>(
        `select armor_class, max_hp, equipment_hp from ${s}.character_sheets where character_id = $1`,
        [who],
      )
      const sheet = wornNumbers({ build, level, maxHp: own, equipmentHp: 0 }, stacks, definitions)
      if (kept!.armor_class !== sheet.ac.total || kept!.max_hp !== sheet.hp)
        wrong.push({
          database: kept,
          sheet: { ac: sheet.ac, hp: sheet.hp },
          class: build.classKey,
          training: build.training,
          level,
          worn: stacks.map((stack) => [
            definitions.get(stack.definition_id)!.name,
            stack.equipped_slot,
            stack.attunement,
          ]),
        })
    }
    expect(magicOn).toBeGreaterThan(100)
    expect(twins).toBeGreaterThan(0)
    expect(wrong.slice(0, 3)).toEqual([])
  },
  120_000,
)
