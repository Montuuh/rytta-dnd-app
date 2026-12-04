// RYT-224: a Player's own copy of an item: their name and picture over the campaign's.
import { localizedName } from '@/shared/lib/translations'
import type { ItemDefinition, ItemStack } from './item'

type Copy = Pick<ItemStack, 'custom_name' | 'image_path'>

/** A copy with its own name or picture reads as its own tile, never merged with the others. */
export const isPersonal = (stack: Copy) => Boolean(stack.custom_name?.trim() || stack.image_path)

export const stackName = (stack: Copy, definition: ItemDefinition, language: string) =>
  stack.custom_name?.trim() || localizedName(definition, language)

export const stackImage = (stack: Copy, definition: ItemDefinition) =>
  stack.image_path ?? definition.image_path ?? null

/** Satchel grouping key: identical plain units share one tile; a personal copy has its own. */
export const groupKey = (stack: ItemStack) => (isPersonal(stack) ? stack.id : stack.definition_id)
