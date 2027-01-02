import { describe, expect, it } from 'vitest'
import type { EquipmentSlot, ItemDefinition, ItemProperties, ItemStack } from '@/features/inventory'
import {
  acBreakdown,
  checkBonus,
  emptyBuild,
  finalAbilities,
  initiative,
  saveBonus,
  skillBonus,
  speedBreakdown,
  spellcasting,
} from './rules'
import {
  abilityChanges,
  activeEffects,
  actingCurses,
  penalties,
  wornBuild,
  wornHitPoints,
  wornOf,
} from './worn'
import { buildSchema, type Build } from './sheet'

let n = 0
const uuid = () => `70000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const item = (
  name: string,
  slot_kind: ItemDefinition['slot_kind'],
  properties: ItemProperties,
  category: ItemDefinition['category'] = 'gear',
) =>
  ({
    id: uuid(),
    name,
    slot_kind,
    properties,
    category,
    translations: null,
  }) as unknown as ItemDefinition
const at = (definition: ItemDefinition, slot: EquipmentSlot | null, attuned = true) => ({
  definition,
  stack: {
    id: uuid(),
    definition_id: definition.id,
    quantity: 1,
    equipped_slot: slot,
    attunement: attuned && definition.properties.attunement ? 'attuned' : null,
  } as ItemStack,
})
const wear = (...pieces: ReturnType<typeof at>[]) =>
  wornOf(
    pieces.map((p) => p.stack),
    new Map(pieces.map((p) => [p.definition.id, p.definition])),
  )
const fighter: Build = {
  ...emptyBuild(),
  classKey: 'fighter',
  baseAbilities: { str: 14, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
}
const read = (build: Build, worn: ReturnType<typeof wear>, level = 5) => {
  const full = wornBuild(build, worn)
  return { full, ac: acBreakdown(full, worn.slots, level, worn.carried) }
}

const mail = item(
  'Chain mail',
  'body',
  { base: 16, dexCap: 0, strReq: 13, stealthDisadvantage: true, armorType: 'heavy' },
  'armor',
)
const plate = item(
  'Plate',
  'body',
  { base: 18, dexCap: 0, strReq: 15, stealthDisadvantage: true, armorType: 'heavy' },
  'armor',
)
const shield = item('Shield +1', 'shield', { acBonus: 3 }, 'shield')
const ring = item('Ring', 'ring', { attunement: true, effects: { acBonus: 1, saveBonus: 1 } })
const cloak = item('Cloak', 'cloak', { attunement: true, effects: { acBonus: 1, saveBonus: 1 } })
const gauntlets = item('Gauntlets', 'hands', {
  attunement: true,
  effects: { abilitySet: { str: 19 } },
})
const amulet = item('Amulet', 'neck', { attunement: true, effects: { abilitySet: { con: 19 } } })
const belt = item('Belt', 'belt', { attunement: true, effects: { abilityBonus: { con: 2 } } })
const elven = item('Elven cloak', 'cloak', {
  attunement: true,
  effects: { advantage: ['stealth'] },
})
const stone = item('Luckstone', 'none', {
  attunement: true,
  effects: { checkBonus: 1, saveBonus: 1 },
})
const robe = item('Robe', 'body', { attunement: true, effects: { unarmoredBase: 15 } })
const bracers = item('Bracers', 'wrists', {
  attunement: true,
  effects: { acBonus: 2, unarmored: true },
})

describe('RYT-290 what is worn on the sheet', () => {
  it('the character of the options page: 21, Strength 19 and +2 to saves', () => {
    const worn = wear(
      at(mail, 'body'),
      at(shield, 'off_hand'),
      at(ring, 'ring_1'),
      at(cloak, 'cloak'),
      at(gauntlets, 'hands'),
    )
    const { full, ac } = read(fighter, worn)
    expect(ac.total).toBe(21)
    expect(ac.parts.map((p) => [p.item?.name ?? p.label ?? p.labelKey, p.value])).toEqual([
      ['Chain mail', 16],
      ['Shield +1', 3],
      ['Ring', 1],
      ['Cloak', 1],
    ])
    expect(finalAbilities(full).str).toBe(19)
    expect(saveBonus(full, 5, 'wis')).toBe(3)
    expect(abilityChanges(fighter, worn)).toMatchObject([
      { ability: 'str', from: 14, to: 19, by: [gauntlets] },
    ])
  })
  it('without attunement its magic does nothing', () => {
    const worn = wear(at(ring, 'ring_1', false), at(amulet, 'neck', false))
    expect(read(fighter, worn).ac.total).toBe(12)
    expect(wornHitPoints(fighter, worn, 5)).toBe(0)
  })
  it('a raised Constitution gives hit points by level, a bonus stops at 20 and a fixed score does not lower', () => {
    expect(wornHitPoints(fighter, wear(at(amulet, 'neck')), 5)).toBe(10)
    expect(wornHitPoints(fighter, wear(at(amulet, 'neck'), at(belt, 'belt')), 5)).toBe(10)
    const sturdy = { ...fighter, baseAbilities: { ...fighter.baseAbilities, con: 19 } }
    expect(abilityChanges(sturdy, wear(at(belt, 'belt')))).toMatchObject([{ to: 20 }])
    expect(abilityChanges(sturdy, wear(at(amulet, 'neck')))).toEqual([])
  })
  it('heavy armour slows who has not its Strength, until something gives it', () => {
    const slow = wear(at(plate, 'body'))
    expect(speedBreakdown(wornBuild(fighter, slow), 5, { equipped: slow.slots }).total).toBe(20)
    expect(penalties(wornBuild(fighter, slow), slow).map((p) => p.kind)).toEqual([
      'strength',
      'stealth',
    ])
    const strong = wear(at(plate, 'body'), at(gauntlets, 'hands'))
    expect(speedBreakdown(wornBuild(fighter, strong), 5, { equipped: strong.slots }).total).toBe(30)
  })
  it('an advantage and a disadvantage in Stealth leave a plain roll', () => {
    const worn = wear(at(mail, 'body'), at(elven, 'cloak'))
    expect(penalties(wornBuild(fighter, worn), worn)).toEqual([])
    expect(activeEffects(worn)).toMatchObject([{ kind: 'advantage', key: 'stealth', evens: true }])
  })
  it('a wizard in plate with a shield: the armour counts, the shield does not, and it is said', () => {
    const wizard = { ...fighter, classKey: 'wizard' }
    const worn = wear(at(plate, 'body'), at(shield, 'off_hand'))
    const { full, ac } = read(wizard, worn)
    expect(ac.total).toBe(18)
    expect(penalties(full, worn).map((p) => p.kind)).toEqual([
      'untrainedArmor',
      'strength',
      'stealth',
      'untrainedShield',
    ])
    const taught = { ...wizard, training: { heavy: true, shield: true } }
    expect(read(taught, worn).ac.total).toBe(21)
    expect(penalties(wornBuild(taught, worn), worn).map((p) => p.kind)).toEqual([
      'strength',
      'stealth',
    ])
  })
  it('a luckstone in the bag counts on checks, saves and initiative', () => {
    const { full } = read(fighter, wear(at(stone, null)))
    expect([
      checkBonus(full, 'dex'),
      skillBonus(full, 5, 'stealth'),
      initiative(full),
      saveBonus(full, 5, 'cha'),
    ]).toEqual([3, 3, 3, 1])
  })
  it('a robe is another way to count armour class, and bracers ask for none', () => {
    expect(read(fighter, wear(at(robe, 'body'))).ac.total).toBe(17)
    expect(read(fighter, wear(at(bracers, 'wrists'))).ac.total).toBe(14)
    expect(read(fighter, wear(at(bracers, 'wrists'), at(mail, 'body'))).ac.total).toBe(16)
  })
  it('a wand of the war mage moves the spell attack and not the save', () => {
    const wand = item('Wand', 'one_hand', { attunement: true, effects: { spellAttackBonus: 2 } })
    const wizard: Build = {
      ...fighter,
      classKey: 'wizard',
      casterKind: 'full',
      spellAbility: 'int',
    }
    expect(spellcasting(wornBuild(wizard, wear(at(wand, 'main_hand'))), 5)).toMatchObject({
      saveDc: 11,
      attack: 5,
    })
  })
  it('the sheet never saves what it wears', () => {
    const full = wornBuild({ ...fighter, training: { shield: true } }, wear(at(ring, 'ring_1')))
    expect(buildSchema.parse(full)).not.toHaveProperty('worn')
    expect(buildSchema.parse(full).training).toEqual({ shield: true })
  })
})

describe('RYT-293 the curses that act', () => {
  const acting = (...pieces: ReturnType<typeof at>[]) =>
    actingCurses(
      pieces.map((p) => p.stack),
      new Map(pieces.map((p) => [p.definition.id, p.definition])),
    ).map((one) => one.name)
  const shield = item('Shield', 'shield', { attunement: true, curse: { keeps: ['attunement'] } })
  const armor = item('Armor', 'body', { attunement: true, curse: { keeps: ['doff'] } })
  const band = item('Band', 'ring', { curse: { keeps: [] } })
  it('follow who is attuned, also with the thing in the satchel', () => {
    expect(acting(at(shield, null))).toEqual(['Shield'])
    expect(acting(at(shield, 'off_hand', false))).toEqual([])
  })
  it('hold who puts on what cannot be taken off, or what asks for no attunement', () => {
    expect(acting(at(armor, 'body', false), at(band, 'ring_1'))).toEqual(['Armor', 'Band'])
    expect(acting(at(armor, null, false), at(band, null))).toEqual([])
  })
})

it('counts once what is attuned, worn and of no kind', () => {
  const axe = item('Axe', 'none', { attunement: true, effects: { hpPerLevel: 1 } }, 'weapon')
  expect(wear(at(axe, 'main_hand')).carried).toEqual([])
  expect(wear(at(axe, null)).carried).toHaveLength(1)
})
