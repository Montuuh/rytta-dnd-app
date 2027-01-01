import { groupKey } from './copy'
import { slotsFor } from './equipment'
import { equipmentSlots, isUsable, type ItemDefinition, type ItemStack } from './item'

/** RYT-292: the piles of a satchel, by what one does with what is in them. */
export const satchelPiles = ['use', 'wear', 'rest', 'worn'] as const
export type SatchelGroup = (typeof satchelPiles)[number]
/** Identical units read as one (J3-23): the largest stack answers for all of them. */
export type Pile = { stack: ItemStack; total: number }

const groupOf = (stack: ItemStack, definition: ItemDefinition): SatchelGroup =>
  stack.equipped_slot
    ? 'worn'
    : isUsable(definition.category)
      ? 'use'
      : slotsFor(definition.slot_kind).length > 0 || definition.properties.bases?.length
        ? 'wear'
        : 'rest'

export function satchelGroups(
  stacks: readonly ItemStack[],
  definitions: ReadonlyMap<string, ItemDefinition>,
): { group: SatchelGroup; piles: Pile[] }[] {
  const groups = new Map<SatchelGroup, Map<string, Pile>>()
  for (const stack of stacks) {
    const definition = definitions.get(stack.definition_id)
    if (!definition || stack.quantity < 1) continue
    const group = groupOf(stack, definition)
    const piles = groups.get(group) ?? new Map<string, Pile>()
    groups.set(group, piles)
    // Two rings of the same kind are worn in two places.
    const key = stack.equipped_slot ? stack.id : groupKey(stack)
    const pile = piles.get(key)
    if (!pile) piles.set(key, { stack, total: stack.quantity })
    else {
      pile.total += stack.quantity
      if (stack.quantity > pile.stack.quantity) pile.stack = stack
    }
  }
  groups.set(
    'worn',
    new Map(
      [...(groups.get('worn') ?? [])].sort(
        ([, a], [, b]) =>
          equipmentSlots.indexOf(a.stack.equipped_slot!) -
          equipmentSlots.indexOf(b.stack.equipped_slot!),
      ),
    ),
  )
  return satchelPiles.flatMap((group) => {
    const piles = [...(groups.get(group)?.values() ?? [])]
    return piles.length > 0 ? [{ group, piles }] : []
  })
}
