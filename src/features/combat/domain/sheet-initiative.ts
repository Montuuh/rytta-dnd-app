import { initiativeBonus, wornBuild, wornOf, type Build } from '@/features/characters'
import type { ItemDefinition, ItemStack } from '@/features/inventory'

/**
 * The initiative of a sheet with what its character wears (RYT-290), as the sheet shows it. Null until both are
 * known: the server refuses a bonus above its own, and one below it would be a worse roll.
 */
export function sheetInitiative(
  read: { sheet: { build: Build | null; level: number } } | null | undefined,
  inventory: { stacks: ItemStack[]; definitions: ItemDefinition[] } | null | undefined,
): number | null {
  if (!read?.sheet.build || !inventory) return null
  const definitions = new Map(inventory.definitions.map((item) => [item.id, item]))
  return initiativeBonus(
    wornBuild(read.sheet.build, wornOf(inventory.stacks, definitions)),
    read.sheet.level,
  )
}
