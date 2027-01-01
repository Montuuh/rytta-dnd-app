import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import {
  bestSlot,
  displacedBy,
  equippedBySlot,
  inventoryQuery,
  wornWith,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'
import { sheetQuery } from '../../api'
import { wornNumbers } from '../../domain/equipment-numbers'
import { attunementOf } from '../../domain/worn'
import { WearLines } from './wear-lines'

/**
 * RYT-292 (L1): what would change for a character with something on that is not theirs yet: the numbers, what
 * they would put away, and whether it asks for an attunement. Nothing while that is not known.
 */
export function WearPreview({
  campaignId,
  characterId,
  definition,
}: {
  campaignId: string
  characterId: string
  definition: ItemDefinition
}) {
  const { state } = useAuth()
  const inventory = useQuery(inventoryQuery(state.user!.id, campaignId, characterId))
  const sheet = useQuery(sheetQuery(state.user!.id, campaignId, characterId))
  const row = sheet.data?.sheet
  const found = useMemo(() => {
    if (!inventory.data || !row?.build) return null
    const definitions = new Map(inventory.data.definitions.map((d) => [d.id, d]))
    definitions.set(definition.id, definition)
    const { stacks } = inventory.data
    const equipped = equippedBySlot(stacks, definitions)
    const slot = bestSlot(definition.slot_kind, equipped)
    if (!slot) return null
    const taken = {
      id: 'taken',
      definition_id: definition.id,
      quantity: 1,
      equipped_slot: null,
    } as ItemStack
    const wearer = {
      build: row.build,
      level: row.level,
      maxHp: row.max_hp,
      equipmentHp: row.equipment_hp,
    }
    return {
      away: displacedBy(definition.slot_kind, slot, equipped).map((entry) => entry.definition),
      before: wornNumbers(wearer, stacks, definitions),
      after: wornNumbers(
        wearer,
        wornWith([...stacks, taken], definitions, taken, slot),
        definitions,
      ),
    }
  }, [inventory.data, row, definition])
  if (!found || !row?.build) return null
  return (
    <div className="wear-preview">
      <WearLines
        definition={definition}
        {...found}
        described
        manualAc={row.build.acOverride !== null}
        attunement={
          definition.properties.attunement &&
          attunementOf(inventory.data?.stacks ?? [], definition.id) !== 'attuned'
            ? 'waits'
            : 'works'
        }
      />
    </div>
  )
}
