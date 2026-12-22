import { groupKey } from './copy'
import { unitPounds, type ItemDefinition, type ItemStack } from './item'

/** What a load is mostly made of: one item that outweighs the rest together, or the heaviest ones. */
export type HeaviestItems = { outweighs: boolean; stacks: ItemStack[] }

/**
 * RYT-262: identical units count together, worn or not, at full weight (what a container saves
 * depends on the whole load, not on one item). `null` when nothing carried weighs anything.
 */
export function heaviestItems(
  stacks: ItemStack[],
  definitions: Map<string, ItemDefinition>,
): HeaviestItems | null {
  const groups = new Map<string, { stack: ItemStack; pounds: number }>()
  let total = 0
  for (const stack of stacks) {
    const definition = definitions.get(stack.definition_id)
    if (!definition || stack.quantity <= 0) continue
    const pounds = stack.quantity * unitPounds(definition)
    if (pounds <= 0) continue
    total += pounds
    const group = groups.get(groupKey(stack))
    if (group) group.pounds += pounds
    else groups.set(groupKey(stack), { stack, pounds })
  }
  const [first, second] = [...groups.values()].sort((a, b) => b.pounds - a.pounds)
  if (!first) return null
  if (!second) return { outweighs: false, stacks: [first.stack] }
  // Pounds have three decimals: a tie is not "more than" because of the last binary digit.
  return first.pounds - (total - first.pounds) > 0.0005
    ? { outweighs: true, stacks: [first.stack] }
    : { outweighs: false, stacks: [first.stack, second.stack] }
}
