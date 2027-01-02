import type { DamageType, ItemEffects, WornAbility } from './effects'
import type { EquipmentSlot, ItemDefinition, ItemStack, SlotKind } from './item'
import { isTrained, type Trained } from './training'

export type Abilities = { str: number; dex: number }
const modifier = (score: number) => Math.floor((score - 10) / 2)
export const proficiencyBonus = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4)

/** Slots an item of this kind may occupy. */
export function slotsFor(kind: SlotKind): EquipmentSlot[] {
  switch (kind) {
    case 'ring':
      return ['ring_1', 'ring_2']
    case 'one_hand':
      return ['main_hand', 'off_hand']
    case 'two_hands':
      return ['main_hand']
    case 'shield':
      return ['off_hand']
    case 'none':
      return []
    default:
      return [kind]
  }
}

export type Equipped = {
  stack: ItemStack
  definition: ItemDefinition
  /** False for an item that asks for an attunement it does not have: its armour and its dice count, its
   * magic does not. */
  works?: boolean
}
type Definitions = Map<string, ItemDefinition>

/** Nobody is attuned to two copies of an item, so any of its rows answers for all of them. */
export const attunementOf = (
  stacks: ItemStack[],
  definitionId: string,
): 'pending' | 'attuned' | null => {
  const mark = stacks.find(
    (stack) => stack.definition_id === definitionId && stack.quantity > 0 && stack.attunement,
  )?.attunement
  // RYT-293: what waits to be examined is not waiting to be attuned to.
  return mark === 'study' ? null : (mark ?? null)
}
export const maxAttuned = 3
/** The items a character is attuned to, of those that ask for it. */
export const attunedTo = (stacks: ItemStack[], definitions: Definitions) =>
  [
    ...new Set(
      stacks
        .filter((stack) => stack.quantity > 0 && stack.attunement === 'attuned')
        .map((stack) => stack.definition_id),
    ),
  ].flatMap((id) => {
    const definition = definitions.get(id)
    return definition?.properties.attunement ? [definition] : []
  })

/** What is worn, by its place. With two copies on of an item that asks for attunement only one works, the
 * first in the order of the places: nobody is attuned to both. */
export function equippedBySlot(stacks: ItemStack[], definitions: Definitions) {
  const map = new Map<EquipmentSlot, Equipped>()
  const working = new Map<string, EquipmentSlot>()
  for (const { definition_id, equipped_slot, quantity } of stacks) {
    const first = working.get(definition_id)
    if (equipped_slot && quantity > 0 && (!first || equipped_slot < first))
      working.set(definition_id, equipped_slot)
  }
  for (const stack of stacks) {
    const definition = definitions.get(stack.definition_id)
    if (!stack.equipped_slot || stack.quantity < 1 || !definition) continue
    const works =
      !definition.properties.attunement ||
      (attunementOf(stacks, definition.id) === 'attuned' &&
        working.get(definition.id) === stack.equipped_slot)
    map.set(stack.equipped_slot, { stack, definition, works })
  }
  return map
}

/** What works without a place of its own, once attuned: an ioun stone, a talisman. */
export function carriedMagic(stacks: ItemStack[], definitions: Definitions): Equipped[] {
  return stacks.flatMap((stack) => {
    const definition = definitions.get(stack.definition_id)
    return definition?.slot_kind === 'none' &&
      definition.properties.attunement &&
      stack.quantity > 0 &&
      stack.equipped_slot === null &&
      stack.attunement === 'attuned'
      ? [{ stack, definition, works: true }]
      : []
  })
}

/**
 * A score with what gives its magic, and by which items: a bonus stops at 20 and never lowers, a fixed score
 * only raises. `private.worn_ability` is the same rule on the server.
 */
export function wornScore(from: number, pieces: readonly Equipped[], ability: WornAbility) {
  const effects = (entry: Equipped) => entry.definition.properties.effects ?? {}
  const adding = pieces.filter((entry) => effects(entry).abilityBonus?.[ability])
  const added = adding.reduce((sum, entry) => sum + effects(entry).abilityBonus![ability]!, 0)
  const raised = added > 0 ? Math.max(from, Math.min(20, from + added)) : from + added
  const fixed = pieces.reduce<Equipped | null>(
    (best, entry) =>
      (effects(entry).abilitySet?.[ability] ?? 0) >
      (best ? effects(best).abilitySet![ability]! : raised)
        ? entry
        : best,
    null,
  )
  return {
    to: Math.max(1, fixed ? effects(fixed).abilitySet![ability]! : raised),
    by: fixed ? [fixed.definition] : adding.map((entry) => entry.definition),
  }
}
/** The Strength that carries the load: the sheet's with what is worn. */
export const wornStrength = (str: number, stacks: ItemStack[], definitions: Definitions) =>
  wornScore(
    str,
    [...equippedBySlot(stacks, definitions).values(), ...carriedMagic(stacks, definitions)].filter(
      (entry) => entry.works !== false,
    ),
    'str',
  ).to

/** An item whose kind waits for somebody to choose it is not worn yet. */
export const needsBase = (definition: Pick<ItemDefinition, 'properties' | 'slot_kind'>) =>
  definition.slot_kind === 'none' && Boolean(definition.properties.bases?.length)

/** A weapon that nobody can attack with: its dice were never written. */
export const lacksDamage = (definition: Pick<ItemDefinition, 'category' | 'properties'>) =>
  definition.category === 'weapon' &&
  !definition.properties.dice &&
  !definition.properties.flatDamage &&
  !definition.properties.bases?.length

/** What is put away when an item goes to a slot, as `wear_item` does it. */
export function displacedBy(
  kind: SlotKind,
  slot: EquipmentSlot,
  equipped: Map<EquipmentSlot, Equipped>,
): Equipped[] {
  const away = equipped.has(slot) ? [equipped.get(slot)!] : []
  const other =
    kind === 'two_hands'
      ? equipped.get('off_hand')
      : slot === 'off_hand' && equipped.get('main_hand')?.definition.slot_kind === 'two_hands'
        ? equipped.get('main_hand')
        : undefined
  return other ? [...away, other] : away
}

/** The stacks as they would be with the item worn there: for the numbers a change would give. */
export function wornWith(
  stacks: ItemStack[],
  definitions: Definitions,
  stack: ItemStack,
  slot: EquipmentSlot,
): ItemStack[] {
  const definition = definitions.get(stack.definition_id)
  if (!definition) return stacks
  const away = new Set(
    displacedBy(definition.slot_kind, slot, equippedBySlot(stacks, definitions)).map(
      (entry) => entry.stack.id,
    ),
  )
  return stacks.flatMap((one) => {
    if (away.has(one.id)) return [{ ...one, equipped_slot: null }]
    if (one.id !== stack.id) return [one]
    const worn = { ...one, quantity: 1, equipped_slot: slot }
    return one.quantity > 1
      ? [
          { ...one, quantity: one.quantity - 1 },
          { ...worn, id: `${one.id}-worn` },
        ]
      : [worn]
  })
}

/** Where an item goes when nobody says where: an empty place for its kind, else the first. */
export function bestSlot(kind: SlotKind, equipped: Map<EquipmentSlot, Equipped>) {
  const slots = slotsFor(kind)
  return slots.find((slot) => displacedBy(kind, slot, equipped).length === 0) ?? slots[0] ?? null
}

export type WeaponTrait = 'light' | 'heavy' | 'reach' | 'thrown' | 'loading' | 'finesse'
const weaponTraits: readonly WeaponTrait[] = [
  'finesse',
  'light',
  'heavy',
  'reach',
  'thrown',
  'loading',
]
export type Attack = {
  stackId: string
  name: string
  attack: number
  dice: string
  damageBonus: number
  damageType: DamageType | null
  versatileDice: string | null
  range: string | null
  ability: 'str' | 'dex'
  abilityMod: number
  proficiency: number
  itemAttackBonus: number
  itemDamageBonus: number
  unarmed?: boolean
  /** RYT-290: what the rules say of this weapon in these hands. */
  extraDamage?: ItemEffects['extraDamage']
  mastery?: string
  traits?: WeaponTrait[]
  /** The extra attack of two light weapons: a bonus action, without the ability in the damage. */
  second?: boolean
  /** The class does not teach it: no proficiency bonus. */
  untrained?: boolean
  /** A heavy weapon for less than 13 of its ability. */
  tooHeavy?: boolean
}

export type AttackOptions = {
  monkLevel?: number
  includeUnarmed?: boolean
  unarmedName?: string
  /** Who attacks, for the training; without it every weapon counts as known. */
  trained?: Trained
  /** The Two-Weapon Fighting style adds the ability to the extra attack. */
  twoWeaponStyle?: boolean
  /** The weapon as the reader and its owner call it. */
  nameOf?: (entry: Equipped) => string
}

export function martialArtsDie(level: number): string {
  if (level >= 17) return '1d12'
  if (level >= 11) return '1d10'
  if (level >= 5) return '1d8'
  return '1d6'
}

/** Attack lines for equipped weapons (plus optional unarmed strike). */
export function attacks(
  abilities: Abilities,
  proficiency: number,
  equipped: Map<EquipmentSlot, Equipped>,
  options?: AttackOptions,
): Attack[] {
  const result: Attack[] = []
  const str = modifier(abilities.str)
  const dex = modifier(abilities.dex)
  const monkUnarmored =
    (options?.monkLevel ?? 0) > 0 &&
    equipped.get('body')?.definition.category !== 'armor' &&
    equipped.get('off_hand')?.definition.category !== 'shield'

  let globalAttackBonus = 0
  let globalDamageBonus = 0
  for (const [, entry] of equipped) {
    if (entry.definition.category !== 'weapon' && entry.works !== false) {
      globalAttackBonus += entry.definition.properties.attackBonus ?? 0
      globalDamageBonus += entry.definition.properties.damageBonus ?? 0
    }
  }
  const held = (['main_hand', 'off_hand'] as const).map((slot) => equipped.get(slot))
  const twoLight = held.every(
    (entry) => entry?.definition.category === 'weapon' && entry.definition.properties.light,
  )

  for (const slot of ['main_hand', 'off_hand'] as const) {
    const entry = equipped.get(slot)
    if (!entry || entry.definition.category !== 'weapon') continue
    const props = entry.definition.properties
    const dice = props.dice ?? (props.flatDamage ? String(props.flatDamage) : null)
    if (!dice) continue
    const martialWeapon =
      monkUnarmored && !props.ranged && entry.definition.slot_kind === 'one_hand'
    const useDex =
      (props.ranged && !(props.finesse && str > dex)) ||
      ((props.finesse || martialWeapon) && dex > str)
    const ability: 'str' | 'dex' = useDex ? 'dex' : 'str'
    const abilityMod = useDex ? dex : str
    const magic = entry.works !== false
    const itemAttackBonus = (magic ? (props.attackBonus ?? 0) : 0) + globalAttackBonus
    const itemDamageBonus = (magic ? (props.damageBonus ?? 0) : 0) + globalDamageBonus
    const second = slot === 'off_hand' && twoLight
    const untrained = options?.trained ? !isTrained(options.trained, entry.definition) : false
    const bonus = untrained ? 0 : proficiency
    const traits = weaponTraits.filter((trait) => props[trait])
    const needs = props.ranged ? abilities.dex : abilities.str
    result.push({
      stackId: entry.stack.id,
      name: options?.nameOf?.(entry) ?? entry.definition.name,
      attack: abilityMod + bonus + itemAttackBonus,
      dice,
      // A blowgun does one point, whoever blows.
      damageBonus:
        (props.dice
          ? second && !options?.twoWeaponStyle
            ? Math.min(0, abilityMod)
            : abilityMod
          : 0) + itemDamageBonus,
      damageType: props.damageType ?? null,
      versatileDice:
        entry.definition.slot_kind === 'one_hand' && !equipped.has('off_hand')
          ? (props.versatileDice ?? null)
          : null,
      range: props.range ?? null,
      ability,
      abilityMod,
      proficiency: bonus,
      itemAttackBonus,
      itemDamageBonus,
      ...(magic && props.effects?.extraDamage && { extraDamage: props.effects.extraDamage }),
      ...(props.mastery && { mastery: props.mastery }),
      ...(traits.length > 0 && { traits }),
      ...(second && { second }),
      ...(untrained && { untrained }),
      ...(props.heavy && needs < 13 && { tooHeavy: true }),
    })
  }

  if (options?.includeUnarmed) {
    const useDex = monkUnarmored && dex > str
    const ability: 'str' | 'dex' = useDex ? 'dex' : 'str'
    const abilityMod = useDex ? dex : str
    result.push({
      stackId: 'unarmed',
      name: options.unarmedName ?? 'Unarmed Strike',
      attack: abilityMod + proficiency + globalAttackBonus,
      dice: monkUnarmored ? martialArtsDie(options?.monkLevel ?? 1) : '1',
      damageBonus: abilityMod + globalDamageBonus,
      damageType: 'bludgeoning',
      versatileDice: null,
      range: null,
      ability,
      abilityMod,
      proficiency,
      itemAttackBonus: globalAttackBonus,
      itemDamageBonus: globalDamageBonus,
      unarmed: true,
    })
  }

  return result
}
