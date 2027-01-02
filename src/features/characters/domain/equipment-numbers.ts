import {
  attacks,
  carriedTenths,
  type Attack,
  type AttackOptions,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'
import {
  acBreakdown,
  finalAbilities,
  hasTwoWeaponStyle,
  proficiencyBonus,
  speedBreakdown,
  type StatBreakdown,
} from './rules'
import type { Abilities, Build } from './sheet'
import { trainedAs, wornBuild, wornHitPoints, wornOf, type Worn, type WornBuild } from './worn'

/** What of a sheet the numbers of its equipment come from. */
export type Wearer = {
  build: Build
  level: number
  /** The whole maximum, with `equipmentHp` in it. */
  maxHp: number
  equipmentHp: number
}
/** RYT-290: a character with these things on, every number that wearing something may change. */
export type WornNumbers = {
  worn: Worn
  build: WornBuild
  abilities: Abilities
  ac: StatBreakdown
  speed: StatBreakdown
  hp: number
  attacks: Attack[]
}

export function wornNumbers(
  { build, level, maxHp, equipmentHp }: Wearer,
  stacks: ItemStack[],
  definitions: Map<string, ItemDefinition>,
  options?: Pick<AttackOptions, 'nameOf' | 'unarmedName'>,
): WornNumbers {
  const worn = wornOf(stacks, definitions)
  const full = wornBuild(build, worn)
  const abilities = finalAbilities(full)
  return {
    worn,
    build: full,
    abilities,
    ac: acBreakdown(full, worn.slots, level, worn.carried),
    speed: speedBreakdown(full, level, {
      equipped: worn.slots,
      carriedTenths: carriedTenths(stacks, definitions),
    }),
    hp: Math.max(1, maxHp - equipmentHp + wornHitPoints(build, worn, level)),
    attacks: attacks(abilities, proficiencyBonus(level), worn.slots, {
      monkLevel: build.classKey === 'monk' ? level : 0,
      includeUnarmed: true,
      trained: trainedAs(build),
      twoWeaponStyle: hasTwoWeaponStyle(build),
      ...options,
    }),
  }
}

export type NumberChange = {
  key: 'ac' | 'attack' | 'speed' | 'hp' | keyof Abilities
  from: number
  to: number
}
/** What changes from one set of things to another, in the order it matters at the table. */
export function numberChanges(before: WornNumbers, after: WornNumbers): NumberChange[] {
  const armed = ({ attacks: [first] }: WornNumbers) => first && first.stackId !== 'unarmed'
  const weapons = armed(before) && armed(after)
  const pairs: NumberChange[] = [
    { key: 'ac', from: before.ac.total, to: after.ac.total },
    // From one weapon to another: a bare hand is not what a weapon is compared with.
    ...(weapons
      ? [{ key: 'attack' as const, from: before.attacks[0]!.attack, to: after.attacks[0]!.attack }]
      : []),
    { key: 'speed', from: before.speed.total, to: after.speed.total },
    { key: 'hp', from: before.hp, to: after.hp },
    ...(Object.keys(before.abilities) as (keyof Abilities)[]).map((key) => ({
      key,
      from: before.abilities[key],
      to: after.abilities[key],
    })),
  ]
  return pairs.filter(({ from, to }) => from !== to)
}
