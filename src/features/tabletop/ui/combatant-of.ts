import type { Combatant } from '@/features/combat'
import type { Item } from '../domain/model'

/** The combatant a token stands for: its own, or that of its character in this fight. */
export const combatantOf = (
  item: Pick<Item, 'combatant_id' | 'character_id'>,
  combatants: ReadonlyMap<string, Combatant> | undefined,
) =>
  (item.combatant_id ? combatants?.get(item.combatant_id) : undefined) ??
  (item.character_id ? combatants?.get(`character:${item.character_id}`) : undefined)
