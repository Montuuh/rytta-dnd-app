import {
  slotsFor,
  type EquipmentSlot,
  type Equipped,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'

/** A place of the figure: a slot, or what works without one. */
export type Place = EquipmentSlot | 'carried'

/** What of the satchel goes in a place: loose, of its kind, and magic without a slot for `carried`. */
export const fitting = (
  place: Place,
  stacks: ItemStack[],
  definitions: Map<string, ItemDefinition>,
): Equipped[] =>
  stacks.flatMap((stack) => {
    const definition = definitions.get(stack.definition_id)
    if (!definition || stack.equipped_slot || stack.quantity < 1) return []
    const fits =
      place === 'carried'
        ? definition.slot_kind === 'none' &&
          Boolean(definition.properties.attunement) &&
          !definition.properties.bases?.length
        : slotsFor(definition.slot_kind).includes(place)
    return fits ? [{ stack, definition }] : []
  })
