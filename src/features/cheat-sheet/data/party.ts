import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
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

/** Straight from the sheets, which a DM reads whole; for anybody else RLS answers with their own. */
async function loadPartySheets(campaignId: string, signal: AbortSignal) {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  const db = getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
  const { data, error } = await db
    .from('character_sheets')
    .select(columns)
    .eq('campaign_id', z.uuid().parse(campaignId))
    .abortSignal(signal)
  if (error) throw error
  return readSheets(data)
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
