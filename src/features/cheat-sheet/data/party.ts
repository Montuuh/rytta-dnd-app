import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { wornOf } from '@/features/characters'
import {
  definitionSchema,
  stackSchema,
  type ItemDefinition,
  type ItemStack,
} from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { quietInterval } from '@/shared/lib/live-poll'
import { readSheets } from '../domain/passives'

/** What the ruler needs of each sheet, a few hundred bytes: a party's sheets are hundreds of KB. */
const columns = [
  'character_id',
  'status',
  'level',
  'portrait_path',
  'base:build->baseAbilities',
  'bonuses:build->bonuses',
  'skills:build->skills',
  'caster:build->casterKind',
  'ability:build->spellAbility',
].join(',')

/** RYT-290: what somebody has on, as little as its rules need. */
const wornRow = stackSchema.pick({
  character_id: true,
  definition_id: true,
  quantity: true,
  equipped_slot: true,
  attunement: true,
})
const wornDefinition = definitionSchema.pick({
  id: true,
  category: true,
  slot_kind: true,
  properties: true,
})

/** Straight from the sheets, which a DM reads whole; for anybody else RLS answers with their own. */
async function loadPartySheets(campaignId: string, signal: AbortSignal) {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  const db = getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
  const campaign = z.uuid().parse(campaignId)
  const [sheets, on] = await Promise.all([
    db.from('character_sheets').select(columns).eq('campaign_id', campaign).abortSignal(signal),
    db
      .from('inventory_items')
      .select('character_id, definition_id, quantity, equipped_slot, attunement')
      .eq('campaign_id', campaign)
      .gt('quantity', 0)
      .or('equipped_slot.not.is.null,attunement.eq.attuned')
      .abortSignal(signal),
  ])
  if (sheets.error) throw sheets.error
  if (on.error) throw on.error
  const stacks = wornRow.array().parse(on.data)
  const ids = [...new Set(stacks.map((stack) => stack.definition_id))]
  const definitions = new Map<string, ItemDefinition>()
  if (ids.length > 0) {
    const { data, error } = await db
      .from('item_definitions')
      .select('id, category, slot_kind, properties')
      .eq('campaign_id', campaign)
      .in('id', ids)
      .abortSignal(signal)
    if (error) throw error
    for (const row of wornDefinition.array().parse(data))
      definitions.set(row.id, row as ItemDefinition)
  }
  const wearers = new Map<string, ItemStack[]>()
  for (const stack of stacks)
    wearers.set(stack.character_id, [
      ...(wearers.get(stack.character_id) ?? []),
      stack as ItemStack,
    ])
  return readSheets(
    sheets.data,
    new Map([...wearers].map(([id, own]) => [id, wornOf(own, definitions)])),
  )
}

/** Under the campaign's characters: whatever changes one of them reads these again. */
export const partySheetsQuery = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: ['private', userId, 'campaign', campaignId, 'characters', 'party-passives'],
    queryFn: ({ signal }) => loadPartySheets(campaignId, signal),
    refetchInterval: quietInterval(campaignId, 60_000),
    refetchIntervalInBackground: false,
    staleTime: 20_000,
    retry: 1,
  })
