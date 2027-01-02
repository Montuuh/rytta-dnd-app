import { z } from 'zod'

/** RYT-290: what an item does to who wears it, as `private.item_effects` checks it. */
export const damageTypes = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const
export type DamageType = (typeof damageTypes)[number]
export const wornAbilities = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type WornAbility = (typeof wornAbilities)[number]
/** What an advantage is on: a skill, a group of saving throws, initiative, or sight alone. */
export const advantageKeys = [
  'stealth',
  'perception',
  'perceptionSight',
  'acrobatics',
  'initiative',
  'saves.spells',
  'saves.poisoned',
] as const
export type AdvantageKey = (typeof advantageKeys)[number]
export const itemTraits = [
  'attackersDisadvantage',
  'hardToSee',
  'waterBreathing',
  'breathesAnywhere',
  'freeAction',
] as const
export type ItemTrait = (typeof itemTraits)[number]
export const senseKeys = ['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const
export type SenseKey = (typeof senseKeys)[number]
export const movementKeys = ['fly', 'swim', 'climb'] as const
export type MovementKey = (typeof movementKeys)[number]

const bonus = (min: number, max: number) => z.number().int().min(min).max(max).optional()
const scores = z.partialRecord(z.enum(wornAbilities), z.number().int().min(-10).max(30))
/** A word this version does not know is left out: the others of the same item keep counting. */
const known = <const T extends readonly string[]>(words: T) =>
  z
    .array(z.string())
    .max(20)
    .transform((list) =>
      list.filter((word): word is T[number] => (words as readonly string[]).includes(word)),
    )

export const itemEffectsSchema = z.object({
  acBonus: bonus(-10, 10),
  /** `acBonus` counts only without armour and without a shield. */
  unarmored: z.boolean().optional(),
  /** Base armour class without armour, plus Dexterity. */
  unarmoredBase: bonus(0, 30),
  saveBonus: bonus(-10, 10),
  /** Every ability check, initiative included. */
  checkBonus: bonus(-10, 10),
  skillBonus: z
    .record(z.string().regex(/^[a-zA-Z]{2,30}$/), z.number().int().min(-10).max(20))
    .optional(),
  spellAttackBonus: bonus(-10, 10),
  spellDcBonus: bonus(-10, 10),
  /** A fixed score, for who has less. */
  abilitySet: scores.optional(),
  /** Added to the score, up to 20. */
  abilityBonus: scores.optional(),
  hpPerLevel: bonus(-10, 10),
  extraDamage: z
    .object({
      dice: z.string().regex(/^\d{1,2}d\d{1,3}$/),
      /** Without one it is of the weapon's own type. */
      type: z.enum(damageTypes).optional(),
    })
    .optional(),
  resistances: known(damageTypes).optional(),
  immunities: known(damageTypes).optional(),
  conditionImmunities: z.array(z.string().max(30)).max(20).optional(),
  advantage: known(advantageKeys).optional(),
  disadvantage: known(advantageKeys).optional(),
  /** Feet. */
  senses: z.partialRecord(z.enum(senseKeys), z.number().min(0).max(1000)).optional(),
  /** Feet; 0 is as fast as on foot. */
  speeds: z.partialRecord(z.enum(movementKeys), z.number().min(0).max(1000)).optional(),
  traits: known(itemTraits).optional(),
  charges: bonus(1, 99),
})
export type ItemEffects = z.infer<typeof itemEffectsSchema>
