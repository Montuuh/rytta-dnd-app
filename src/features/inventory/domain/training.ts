import type { ItemDefinition } from './item'

/** RYT-290: what a character knows how to wear and wield, as the 2024 rules give it. */
export const trainingKeys = ['light', 'medium', 'heavy', 'shield', 'simple', 'martial'] as const
export type TrainingKey = (typeof trainingKeys)[number]
/** What the sheet says over the class: a feat, a subclass, or a table that decided so. */
export type TrainingChoice = Partial<Record<TrainingKey, boolean>>

type ClassTraining = {
  armor: readonly TrainingKey[]
  martial: true | false | ((weapon: ItemDefinition['properties']) => boolean)
}
const classes: Record<string, ClassTraining> = {
  barbarian: { armor: ['light', 'medium', 'shield'], martial: true },
  bard: { armor: ['light'], martial: false },
  cleric: { armor: ['light', 'medium', 'shield'], martial: false },
  druid: { armor: ['light', 'shield'], martial: false },
  fighter: { armor: ['light', 'medium', 'heavy', 'shield'], martial: true },
  monk: { armor: [], martial: (weapon) => Boolean(weapon.light) },
  paladin: { armor: ['light', 'medium', 'heavy', 'shield'], martial: true },
  ranger: { armor: ['light', 'medium', 'shield'], martial: true },
  rogue: { armor: ['light'], martial: (weapon) => Boolean(weapon.light || weapon.finesse) },
  sorcerer: { armor: [], martial: false },
  warlock: { armor: ['light'], martial: false },
  wizard: { armor: [], martial: false },
}

/** The classes that use the mastery of their weapons. */
export const weaponMasters: ReadonlySet<string> = new Set([
  'barbarian',
  'fighter',
  'paladin',
  'ranger',
  'rogue',
])

export type Trained = { classKey: string; training?: TrainingChoice }

/** Which training an item asks for, or null when it asks for none or does not say. */
export function trainingFor(
  definition: Pick<ItemDefinition, 'category' | 'properties'>,
): TrainingKey | null {
  if (definition.category === 'armor') return definition.properties.armorType ?? null
  if (definition.category === 'shield') return 'shield'
  if (definition.category === 'weapon') return definition.properties.proficiency ?? null
  return null
}

/**
 * Whether who wears it is trained in it. A class that is not of the SRD says nothing, and then it counts
 * as trained: no penalty is invented. `private.knows_shield` is the same rule for shields.
 */
export function isTrained(
  { classKey, training }: Trained,
  definition: Pick<ItemDefinition, 'category' | 'properties'>,
) {
  const key = trainingFor(definition)
  if (!key) return true
  const said = training?.[key]
  if (said !== undefined) return said
  const known = classes[classKey]
  if (!known) return true
  if (key === 'simple') return true
  if (key !== 'martial') return known.armor.includes(key)
  return typeof known.martial === 'function' ? known.martial(definition.properties) : known.martial
}
