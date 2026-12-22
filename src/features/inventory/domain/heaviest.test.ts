import { describe, expect, it } from 'vitest'
import { heaviestItems } from './heaviest'
import { definitionSchema, type ItemDefinition, type ItemStack } from './item'

const uuid = () => crypto.randomUUID()
const campaign = uuid()
const item = (name: string, weight_lb: number): ItemDefinition =>
  definitionSchema.parse({
    id: uuid(),
    campaign_id: campaign,
    name,
    category: 'gear',
    icon: 'backpack',
    rarity: 'common',
    weight_tenths: Math.round(weight_lb * 10),
    weight_lb,
    value_gp: null,
    description: '',
    slot_kind: 'none',
    properties: {},
    origin: 'dm',
    archived: false,
    created_by: null,
    revision: 0,
  })
const stack = (def: ItemDefinition, quantity = 1, more: Partial<ItemStack> = {}): ItemStack => ({
  id: uuid(),
  campaign_id: campaign,
  character_id: campaign,
  definition_id: def.id,
  quantity,
  equipped_slot: null,
  source: 'dm',
  notes: '',
  custom_name: null,
  image_path: null,
  revision: 0,
  ...more,
})
const read = (stacks: ItemStack[], defs: ItemDefinition[]) => {
  const byId = new Map(defs.map((def) => [def.id, def]))
  const found = heaviestItems(stacks, byId)
  return (
    found && {
      outweighs: found.outweighs,
      names: found.stacks.map((s) => s.custom_name ?? byId.get(s.definition_id)!.name),
    }
  )
}

describe('what weighs most', () => {
  const pack = item('Pack', 55)
  const armor = item('Armor', 13)
  const bow = item('Bow', 2)
  const arrow = item('Arrow', 0.05)
  const defs = [pack, armor, bow, arrow]

  it('names the one item that outweighs everything else together', () => {
    expect(read([stack(bow), stack(armor), stack(pack), stack(arrow, 20)], defs)).toEqual({
      outweighs: true,
      names: ['Pack'],
    })
  })
  it('otherwise names the two heaviest, heaviest first', () => {
    const plate = item('Plate', 65)
    expect(read([stack(bow), stack(pack), stack(plate)], [...defs, plate])).toEqual({
      outweighs: true,
      names: ['Plate'],
    })
    expect(read([stack(bow, 6), stack(pack), stack(plate)], [...defs, plate])).toEqual({
      outweighs: false,
      names: ['Plate', 'Pack'],
    })
  })
  it('does not say a half weighs more than the other half', () => {
    const tenth = item('Tenth', 0.1)
    const rest = item('Rest', 0.3)
    expect(read([stack(tenth, 3), stack(rest)], [tenth, rest])?.outweighs).toBe(false)
  })
  it('adds identical units, worn or loose, and keeps a personal copy apart', () => {
    const plain = [stack(armor, 1, { equipped_slot: 'body' }), stack(armor, 4)]
    expect(read([stack(pack), ...plain], defs)).toEqual({ outweighs: true, names: ['Armor'] })
    const own = stack(armor, 4, { custom_name: 'Mine' })
    expect(read([stack(pack), stack(armor), own], defs)).toEqual({
      outweighs: false,
      names: ['Pack', 'Mine'],
    })
  })
  it('compares one item with nothing, and says nothing of weightless things', () => {
    const feather = item('Feather', 0)
    expect(read([stack(pack), stack(feather)], [pack, feather])).toEqual({
      outweighs: false,
      names: ['Pack'],
    })
    expect(read([stack(feather, 9)], [feather])).toBeNull()
    expect(read([stack(pack, 0)], [pack])).toBeNull()
  })
})
