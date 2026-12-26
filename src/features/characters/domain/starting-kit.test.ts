import { describe, expect, it } from 'vitest'
import classData from '../../../../tests/fixtures/srd/classes.json'
import originData from '../../../../tests/fixtures/srd/origins.json'
import basicItems from '../../../../tests/fixtures/srd/items/basic-items.json'
import glossary from '../../../../tests/fixtures/srd/glossary/index.json'
import { srdClass, srdClasses } from '../../../../tests/fixtures/srd/classes'
import { srdBackground, srdOrigins } from '../../../../tests/fixtures/srd/origins'
import { buildClassCatalog, classIndexSchema } from './class-catalog'
import { spellbookPerLevel } from './level-up'
import { backgroundIndexSchema } from './origin-catalog'
import {
  kitGold,
  kitOptions,
  kitStartSchema,
  resolveKit,
  spellbookAtFirstLevel,
  spellTargets,
  suggestedSpells,
  type KitStart,
} from './starting-kit'

const srdClassKeys = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
]
const itemKeys = new Set(basicItems.items.map((item) => item.key))
const spells = new Map(
  glossary
    .filter((row) => row.cat === 'spell')
    .map((row) => [row.id, row as { lv?: number; cl?: string[] }]),
)
const kits: [string, KitStart | undefined][] = [
  ...srdClasses.classes.map((def): [string, KitStart | undefined] => [def.key, def.start]),
  ...srdOrigins.backgrounds.map((def): [string, KitStart | undefined] => [def.key, def.start]),
]

describe('RYT-247 starting kits of the SRD', () => {
  it('gives every SRD class and background a kit, with gold in every option', () => {
    expect(srdClasses.classes.map((def) => def.key).sort()).toEqual(srdClassKeys)
    expect(srdOrigins.backgrounds.map((def) => def.key).sort()).toEqual([
      'acolyte',
      'criminal',
      'sage',
      'soldier',
    ])
    for (const [key, start] of kits) {
      expect(start, key).toBeDefined()
      expect(kitOptions(start)[0]?.id, key).toBe('A')
      expect(kitOptions(start).at(-1)?.items, key).toEqual([])
    }
    for (const def of srdOrigins.backgrounds) expect(kitGold(def.start, 'B'), def.key).toBe(50)
  })

  it('names only items of the basic set, and equips at most one item a slot', () => {
    for (const [key, start] of kits)
      for (const option of kitOptions(start)) {
        const slots: string[] = []
        for (const line of option.items) {
          const refs = 'choose' in line ? line.choose : [line.ref]
          for (const ref of refs) expect(itemKeys.has(ref), `${key} ${option.id} ${ref}`).toBe(true)
          if ('equip' in line && line.equip) slots.push(line.equip)
        }
        expect(new Set(slots).size, `${key} ${option.id}`).toBe(slots.length)
      }
  })

  it('equips the armour, shield and main weapon of option A', () => {
    const equipped = (key: string) =>
      resolveKit(srdClass(key).start, { option: 'A' })!.items.filter((item) => item.equip)
    expect(equipped('cleric').map((item) => [item.ref, item.equip])).toEqual([
      ['chainShirt', 'body'],
      ['shield', 'off_hand'],
      ['mace', 'main_hand'],
    ])
    expect(equipped('barbarian').map((item) => item.ref)).toEqual(['greataxe'])
    for (const key of srdClassKeys)
      expect(
        equipped(key).some((item) => item.equip === 'main_hand'),
        key,
      ).toBe(true)
  })

  it('suggests spells of the glossary that the class can cast, as many as it starts with', () => {
    for (const def of srdClasses.classes) {
      const targets = spellTargets(def, 1)
      const suggested = suggestedSpells(def)
      if (def.caster === 'none') {
        expect(def.suggested, def.key).toBeUndefined()
        continue
      }
      const lists: [string[], number][] = [
        [suggested.cantrips, 0],
        [suggested.spells, 1],
        [suggested.spellbook ?? [], 1],
      ]
      for (const [list, level] of lists)
        for (const id of list) {
          expect(spells.get(id)?.cl, `${def.key} ${id}`).toContain(def.key)
          expect(spells.get(id)?.lv, `${def.key} ${id}`).toBe(level)
        }
      expect(suggested.cantrips.length, def.key).toBe(targets.cantrips)
      expect(suggested.spells.length, def.key).toBe(targets.prepared)
      if (def.key === 'wizard') {
        expect(suggested.spellbook).toHaveLength(targets.spellbook)
        expect(suggested.spellbook).toEqual(expect.arrayContaining(suggested.spells))
      }
    }
  })

  it('counts cantrips from the class tables and the Wizard book by level', () => {
    expect(spellTargets(srdClass('cleric'), 1)).toEqual({ cantrips: 3, prepared: 4, spellbook: 0 })
    expect(spellTargets(srdClass('cleric'), 4).cantrips).toBe(4)
    expect(spellTargets(srdClass('sorcerer'), 10).cantrips).toBe(6)
    expect(spellTargets(srdClass('warlock'), 20).cantrips).toBe(4)
    expect(spellTargets(srdClass('paladin'), 1)).toEqual({ cantrips: 0, prepared: 2, spellbook: 0 })
    expect(spellTargets(srdClass('fighter'), 5)).toEqual({ cantrips: 0, prepared: 0, spellbook: 0 })
    expect(spellTargets(srdClass('wizard'), 1)).toEqual({ cantrips: 3, prepared: 4, spellbook: 6 })
    expect(spellTargets(srdClass('wizard'), 3).spellbook).toBe(
      spellbookAtFirstLevel + 2 * spellbookPerLevel,
    )
    for (const def of srdClasses.classes)
      expect(Boolean(def.cantripCounts), def.key).toBe(def.cantrips)
  })

  it('leaves the cantrips of a pack class without a table unknown', () => {
    const catalog = buildClassCatalog([
      {
        cat: 'class',
        key: 'b00c5000--hexblade',
        en: 'Hexblade',
        es: 'Filo maldito',
        data: {
          hitDie: 10,
          saves: ['wis', 'cha'],
          skillCount: 2,
          skills: 'any',
          caster: 'pact',
          spellAbility: 'cha',
          prepared: Array.from({ length: 20 }, () => 2),
          cantrips: true,
        },
      },
    ])
    const def = catalog.classes[0]!
    expect(def.start).toBeUndefined()
    expect(kitOptions(def.start)).toEqual([])
    expect(resolveKit(def.start, { option: 'A' })).toBeNull()
    expect(spellTargets(def, 1)).toEqual({ cantrips: null, prepared: 2, spellbook: 0 })
    expect(suggestedSpells(def)).toEqual({ cantrips: [], spells: [] })
  })

  it('resolves an option with its defaults, a pick or a gold swap', () => {
    const bard = srdClass('bard').start
    expect(resolveKit(bard, { option: 'A' })).toEqual({
      option: 'A',
      gold: 19,
      items: [
        { line: 'leather', ref: 'leather', qty: 1, equip: 'body' },
        { line: 'dagger', ref: 'dagger', qty: 2, equip: 'main_hand' },
        { line: 'instrument', ref: 'lute', qty: 1 },
        { line: 'entertainersPack', ref: 'entertainersPack', qty: 1 },
      ],
    })
    expect(resolveKit(bard, { option: 'A', picks: { instrument: 'viol' } })?.items[2]?.ref).toBe(
      'viol',
    )
    expect(resolveKit(bard, { option: 'B' })).toEqual({ option: 'B', gold: 90, items: [] })
    expect(resolveKit(bard, { option: 'C' })).toBeNull()
    expect(resolveKit(bard, { option: 'A', picks: { instrument: 'longsword' } })).toBeNull()
    expect(resolveKit(bard, { option: 'A', picks: { dagger: 'dagger' } })).toBeNull()
    expect(resolveKit(bard, { option: 'B', picks: { instrument: 'lute' } })).toBeNull()
    expect(resolveKit(bard, { option: 'A', picks: { toString: 'lute' } })).toBeNull()
  })

  it('carries the gold the SRD prints', () => {
    const gold = (start: KitStart | undefined) =>
      kitOptions(start).map((option) => [option.id, option.gold])
    expect(gold(srdClass('ranger').start)).toEqual([
      ['A', 7],
      ['B', 150],
    ])
    expect(gold(srdClass('fighter').start)).toEqual([
      ['A', 4],
      ['B', 11],
      ['C', 155],
    ])
    expect(kitGold(srdBackground('soldier').start, 'A')).toBe(14)
    expect(kitGold(srdClass('wizard').start, 'B')).toBe(55)
    expect(kitGold(srdClass('wizard').start, 'C')).toBe(0)
    expect(kitGold(undefined, 'A')).toBe(0)
  })

  it('parses every class and background index of the SRD', () => {
    for (const row of classData.classes)
      expect(classIndexSchema.safeParse(row.data.index).success, row.key).toBe(true)
    for (const row of originData.backgrounds)
      expect(backgroundIndexSchema.safeParse(row.data.index).success, row.key).toBe(true)
  })

  it('refuses a kit beyond its caps or with a default outside its list', () => {
    const option = (items: unknown[], gold = 1) => ({ options: [{ id: 'A', gold, items }] })
    const ok = { id: 'dagger', ref: 'dagger', qty: 1 }
    expect(kitStartSchema.safeParse(option([ok])).success).toBe(true)
    expect(kitStartSchema.safeParse(option([ok], 99999)).success).toBe(false)
    expect(kitStartSchema.safeParse(option([{ ...ok, qty: 0 }])).success).toBe(false)
    expect(kitStartSchema.safeParse(option([ok, ok])).success).toBe(false)
    expect(kitStartSchema.safeParse(option([{ ...ok, equip: 'head' }])).success).toBe(false)
    expect(
      kitStartSchema.safeParse(
        option([{ id: 'set', choose: ['lute', 'viol'], default: 'drum', qty: 1 }]),
      ).success,
    ).toBe(false)
    expect(
      kitStartSchema.safeParse({
        options: [
          { id: 'A', gold: 1, items: [] },
          { id: 'A', gold: 2, items: [] },
        ],
      }).success,
    ).toBe(false)
    // A broken kit makes the class itself unreadable, as any other bad index field does.
    const fighter = classData.classes.find((row) => row.key === 'fighter')!.data.index
    expect(classIndexSchema.safeParse({ ...fighter, start: option([ok], -1) }).success).toBe(false)
  })
})
