import {
  attunedTo,
  attunementOf,
  carriedMagic,
  equippedBySlot,
  isTrained,
  trainingFor,
  wornScore,
  type AdvantageKey,
  type DamageType,
  type Equipped,
  type EquipmentSlot,
  type ItemDefinition,
  type ItemStack,
  type ItemTrait,
  type MovementKey,
  type SenseKey,
  type TrainingKey,
} from '@/features/inventory'
import type { Build } from './sheet'
import { abilityKeys, type Ability, type Skill } from './srd'

/**
 * RYT-290: what a character wears, read once for every number of the sheet. `private.recompute_worn` is the same
 * rule on the server for armour class and hit points.
 */
export type Worn = {
  slots: Map<EquipmentSlot, Equipped>
  /** Attuned and without a place of its own. */
  carried: Equipped[]
}
export const wornOf = (stacks: ItemStack[], definitions: Map<string, ItemDefinition>): Worn => ({
  slots: equippedBySlot(stacks, definitions),
  carried: carriedMagic(stacks, definitions),
})
export const nothingWorn: Worn = { slots: new Map(), carried: [] }

/** RYT-293: the told curses that act now: of what is attuned, or worn if it asks for no attunement or cannot be taken off. */
export const actingCurses = (stacks: ItemStack[], definitions: Map<string, ItemDefinition>) => [
  ...new Set(
    stacks.flatMap((stack) => {
      const definition = definitions.get(stack.definition_id)
      const curse = definition?.properties.curse
      if (!definition || !curse || stack.quantity < 1) return []
      const worn = stack.equipped_slot !== null
      return stack.attunement === 'attuned' ||
        (worn && (!definition.properties.attunement || curse.keeps.includes('doff')))
        ? [definition]
        : []
    }),
  ),
]

/** What gives its magic now, in the order of the body. */
export const working = ({ slots, carried }: Worn) =>
  [...slots.values(), ...carried].filter((entry) => entry.works !== false)
const effectsOf = (entry: Equipped) => entry.definition.properties.effects ?? {}

/** Bonuses that are not a score: they travel with the build that the sheet shows, and are never saved. */
export type WornSums = {
  save: number
  check: number
  skills: Partial<Record<Skill, number>>
  spellAttack: number
  spellDc: number
}
export type WornBuild = Build & { worn?: WornSums }

const score = (build: Pick<Build, 'baseAbilities' | 'bonuses'>, key: Ability) =>
  Math.min(30, build.baseAbilities[key] + build.bonuses[key])

export type AbilityChange = { ability: Ability; from: number; to: number; by: ItemDefinition[] }
/** The scores that what is worn changes, and by which item. A bonus stops at 20, a fixed score only raises. */
export function abilityChanges(
  build: Pick<Build, 'baseAbilities' | 'bonuses'>,
  worn: Worn,
): AbilityChange[] {
  const pieces = working(worn)
  return abilityKeys.flatMap((ability) => {
    const from = score(build, ability)
    const { to, by } = wornScore(from, pieces, ability)
    return to === from ? [] : [{ ability, from, to, by }]
  })
}

/** The build as the sheet reads it with everything on: scores changed, bonuses beside them. Not for saving. */
export function wornBuild<T extends Pick<Build, 'baseAbilities' | 'bonuses'>>(
  build: T,
  worn: Worn,
): T & { worn: WornSums } {
  const pieces = working(worn)
  const sum = (key: 'saveBonus' | 'checkBonus' | 'spellAttackBonus' | 'spellDcBonus') =>
    pieces.reduce((total, entry) => total + (effectsOf(entry)[key] ?? 0), 0)
  const skills: Partial<Record<Skill, number>> = {}
  for (const entry of pieces)
    for (const [skill, value] of Object.entries(effectsOf(entry).skillBonus ?? {}))
      skills[skill as Skill] = (skills[skill as Skill] ?? 0) + value
  const baseAbilities = { ...build.baseAbilities }
  for (const { ability, to } of abilityChanges(build, worn))
    baseAbilities[ability] = to - build.bonuses[ability]
  return {
    ...build,
    baseAbilities,
    worn: {
      save: sum('saveBonus'),
      check: sum('checkBonus'),
      skills,
      spellAttack: sum('spellAttackBonus'),
      spellDc: sum('spellDcBonus'),
    },
  }
}

const modifier = (value: number) => Math.floor((value - 10) / 2)
/** Hit points the maximum has from what is worn: a raised Constitution and what gives some by level. */
export function wornHitPoints(build: Build, worn: Worn, level: number) {
  const con = abilityChanges(build, worn).find((change) => change.ability === 'con')
  return (
    level *
    ((con ? modifier(con.to) - modifier(con.from) : 0) +
      working(worn).reduce((total, entry) => total + (effectsOf(entry).hpPerLevel ?? 0), 0))
  )
}

export const trainedAs = (build: Pick<Build, 'classKey' | 'training'>) => ({
  classKey: build.classKey,
  training: build.training,
})

/** What is worn and goes against its wearer. */
export type Penalty =
  /** Strength and Dexterity tests with disadvantage, and no spells. */
  | { kind: 'untrainedArmor'; key: TrainingKey; item: ItemDefinition }
  /** The shield gives nothing. */
  | { kind: 'untrainedShield'; key: TrainingKey; item: ItemDefinition }
  | { kind: 'untrainedWeapon'; key: TrainingKey; item: ItemDefinition }
  /** 10 feet less. */
  | { kind: 'strength'; needs: number; item: ItemDefinition }
  | { kind: 'stealth'; item: ItemDefinition }
  | { kind: 'heavyWeapon'; ability: 'str' | 'dex'; item: ItemDefinition }
  /** A weapon whose dice nobody wrote. */
  | { kind: 'noDamage'; item: ItemDefinition }

const burdens = new Set(['encumbered', 'heavy', 'over'])
/** Feet that the weight carried takes from a speed. */
export const burden = (speed: { parts: { key: string; value: number }[] }) =>
  -speed.parts.filter((part) => burdens.has(part.key)).reduce((sum, part) => sum + part.value, 0)

/** The Strength a heavy armour asks for, when its wearer has less. `build` is the worn one. */
export function missingStrength(build: Build, worn: Worn) {
  const body = worn.slots.get('body')?.definition
  const needs = body?.category === 'armor' ? (body.properties.strReq ?? 0) : 0
  return needs > score(build, 'str') ? { needs, item: body! } : null
}

export function penalties(build: WornBuild, worn: Worn): Penalty[] {
  const list: Penalty[] = []
  const trained = trainedAs(build)
  const body = worn.slots.get('body')?.definition
  const unknown = (item: ItemDefinition) => !isTrained(trained, item)
  if (body?.category === 'armor') {
    if (unknown(body)) list.push({ kind: 'untrainedArmor', key: trainingFor(body)!, item: body })
    const strength = missingStrength(build, worn)
    if (strength) list.push({ kind: 'strength', ...strength })
    if (body.properties.stealthDisadvantage && !hasAdvantage(worn, 'stealth'))
      list.push({ kind: 'stealth', item: body })
  }
  for (const slot of ['main_hand', 'off_hand'] as const) {
    const item = worn.slots.get(slot)?.definition
    if (!item) continue
    if (item.category === 'shield' && unknown(item))
      list.push({ kind: 'untrainedShield', key: 'shield', item })
    if (item.category !== 'weapon') continue
    const { dice, flatDamage, heavy, ranged } = item.properties
    if (!dice && !flatDamage) {
      list.push({ kind: 'noDamage', item })
      continue
    }
    if (unknown(item)) list.push({ kind: 'untrainedWeapon', key: trainingFor(item)!, item })
    const ability = ranged ? 'dex' : 'str'
    if (heavy && score(build, ability) < 13) list.push({ kind: 'heavyWeapon', ability, item })
  }
  return list
}

const hasAdvantage = (worn: Worn, key: AdvantageKey) =>
  working(worn).some((entry) => effectsOf(entry).advantage?.includes(key))

/** What is worn and is neither a score nor a number of the sheet, each with the items that give it. */
export type Active =
  | { kind: 'save' | 'check' | 'spellAttack' | 'spellDc'; value: number; items: ItemDefinition[] }
  | { kind: 'skill'; skill: Skill; value: number; items: ItemDefinition[] }
  | { kind: 'advantage'; key: AdvantageKey; items: ItemDefinition[]; evens?: boolean }
  | { kind: 'resistance' | 'immunity'; damage: DamageType; items: ItemDefinition[] }
  | { kind: 'conditionImmunity'; condition: string; items: ItemDefinition[] }
  | { kind: 'sense'; sense: SenseKey; feet: number; items: ItemDefinition[] }
  | { kind: 'speed'; way: MovementKey; feet: number; items: ItemDefinition[] }
  | { kind: 'trait'; trait: ItemTrait; items: ItemDefinition[] }
  | { kind: 'charges'; value: number; items: ItemDefinition[] }

export function activeEffects(worn: Worn): Active[] {
  const found = new Map<string, Active>()
  const add = (key: string, next: Active) => {
    const same = found.get(key)
    if (!same) return void found.set(key, next)
    same.items.push(...next.items)
    if ('value' in same && 'value' in next && same.kind !== 'charges') same.value += next.value
    if ('feet' in same && 'feet' in next) same.feet = Math.max(same.feet, next.feet)
  }
  const noisy = worn.slots.get('body')?.definition
  const noise = noisy?.category === 'armor' && Boolean(noisy.properties.stealthDisadvantage)
  for (const { definition } of working(worn)) {
    const fx = definition.properties.effects
    if (!fx) continue
    const items = () => [definition]
    for (const [kind, value] of [
      ['save', fx.saveBonus],
      ['check', fx.checkBonus],
      ['spellAttack', fx.spellAttackBonus],
      ['spellDc', fx.spellDcBonus],
    ] as const)
      if (value) add(kind, { kind, value, items: items() })
    for (const [skill, value] of Object.entries(fx.skillBonus ?? {}))
      add(`skill.${skill}`, { kind: 'skill', skill: skill as Skill, value, items: items() })
    for (const key of fx.advantage ?? [])
      add(`advantage.${key}`, {
        kind: 'advantage',
        key,
        items: items(),
        // An advantage and a disadvantage of the same test leave a plain roll.
        ...(key === 'stealth' && noise && { evens: true }),
      })
    for (const damage of fx.resistances ?? [])
      add(`resistance.${damage}`, { kind: 'resistance', damage, items: items() })
    for (const damage of fx.immunities ?? [])
      add(`immunity.${damage}`, { kind: 'immunity', damage, items: items() })
    for (const condition of fx.conditionImmunities ?? [])
      add(`condition.${condition}`, { kind: 'conditionImmunity', condition, items: items() })
    for (const [sense, feet] of Object.entries(fx.senses ?? {}))
      add(`sense.${sense}`, { kind: 'sense', sense: sense as SenseKey, feet, items: items() })
    for (const [way, feet] of Object.entries(fx.speeds ?? {}))
      add(`speed.${way}`, { kind: 'speed', way: way as MovementKey, feet, items: items() })
    for (const trait of fx.traits ?? [])
      add(`trait.${trait}`, { kind: 'trait', trait, items: items() })
    if (fx.charges)
      add(`charges.${definition.id}`, { kind: 'charges', value: fx.charges, items: items() })
  }
  // A resistance says nothing beside an immunity to the same damage.
  return [...found.values()].filter(
    (one) => one.kind !== 'resistance' || !found.has(`immunity.${one.damage}`),
  )
}

/** How the attunement of a worn piece stands; `twin`: another copy of it is the one that works. Null for what
 * asks for none. */
export function markOf(stacks: ItemStack[], entry: Equipped) {
  if (!entry.definition.properties.attunement) return null
  const mark = attunementOf(stacks, entry.definition.id)
  return mark === 'attuned' && entry.works === false ? 'twin' : (mark ?? 'free')
}
export { attunedTo, attunementOf }
