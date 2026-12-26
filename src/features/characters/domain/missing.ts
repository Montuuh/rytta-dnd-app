import type { ClassDef } from './class-catalog'
import type { Build } from './sheet'
import { spellTargets } from './starting-kit'

/**
 * RYT-247 (S6 A): what keeps a finished character from playing, for the sheet's "Te falta" card.
 * Only what blocks play counts: a level up the party is waiting for, cantrips and spells still to
 * choose, no weapon in a hand and an origin left open. Nothing optional (portrait, traits,
 * languages). Every line ticks itself from the saved sheet and inventory: nothing here writes.
 */
export type MissingItem =
  | { kind: 'levelUp'; level: number }
  | { kind: 'cantrips'; count: number }
  | { kind: 'spells'; count: number }
  /** `kit`: the starting kit can still be claimed, and it brings the weapon. */
  | { kind: 'weapon'; via: 'kit' | 'inventory' }
  | { kind: 'origin' }
export type MissingKind = MissingItem['kind']

export type MissingInput = {
  build: Pick<Build, 'spells' | 'speciesKey' | 'speciesLabel' | 'backgroundKey' | 'backgroundLabel'>
  level: number
  /** The campaign's class; null for a home-made class or while the classes load (no spell lines). */
  classDef: Pick<ClassDef, 'key' | 'caster' | 'prepared' | 'cantrips' | 'cantripCounts'> | null
  /** The categories of what the character holds in its hands; null when the inventory is not
   * known or not open to this viewer (no weapon line, unless the kit can be claimed). */
  inventory: { hands: readonly { category: string }[] } | null
  kit: { claimable: boolean }
  /** The party level is above the character's: the level it rises to next. */
  levelUpDue: { level: number } | null
}

/** Species or background neither chosen nor written by hand (the rule the hero had). */
export const originUnset = (build: MissingInput['build']) =>
  (!build.speciesKey && !build.speciesLabel.trim()) ||
  (!build.backgroundKey && !build.backgroundLabel.trim())

/** Cantrips and spells still to choose at this level: a Wizard fills its book, any other caster
 * the number of spells its class prepares. Preparing them is left to the table. */
export function spellsToChoose(input: Pick<MissingInput, 'build' | 'level' | 'classDef'>) {
  const def = input.classDef
  if (!def || def.caster === 'none') return { cantrips: 0, spells: 0 }
  const targets = spellTargets(def, input.level)
  const cantrips = input.build.spells.filter((spell) => spell.level === 0).length
  const spells = input.build.spells.length - cantrips
  const wanted = targets.spellbook > 0 ? targets.spellbook : targets.prepared
  return {
    cantrips: targets.cantrips === null ? 0 : Math.max(0, targets.cantrips - cantrips),
    spells: Math.max(0, wanted - spells),
  }
}

export function missingItems(input: MissingInput): MissingItem[] {
  const items: MissingItem[] = []
  if (input.levelUpDue) items.push({ kind: 'levelUp', level: input.levelUpDue.level })
  const spells = spellsToChoose(input)
  if (spells.cantrips > 0) items.push({ kind: 'cantrips', count: spells.cantrips })
  if (spells.spells > 0) items.push({ kind: 'spells', count: spells.spells })
  if (input.kit.claimable) items.push({ kind: 'weapon', via: 'kit' })
  else if (input.inventory && !input.inventory.hands.some((held) => held.category === 'weapon'))
    items.push({ kind: 'weapon', via: 'inventory' })
  if (originUnset(input.build)) items.push({ kind: 'origin' })
  return items
}
