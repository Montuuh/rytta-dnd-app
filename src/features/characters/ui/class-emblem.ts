import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { firstRead } from '@/shared/lib/first-read'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { partyOverviewQuery } from '../api'

/** RYT-172: the class's own emblem by class key, in the open campaign; null when nobody painted it. */
export const useClassEmblemOf = () => useClassEmblemsFor(useAuth().state.user?.id).ofClass

/** RYT-269: what a character without a portrait wears, by class key: the adventurer when need be. */
export const useFaceEmblemOf = () => useClassEmblemsFor(useAuth().state.user?.id).ofFace

/**
 * The class key by character id, for screens that only hold a character id (initiative, the
 * campfire, an order). It reads the party overview from the cache the Party screen fills and fetches
 * it once when cold (no polling). Undefined while it is not known, which stays so when it cannot be
 * read and for somebody who is not in the party any more.
 */
function useClassKeys(campaignId: string) {
  const { state } = useAuth()
  const overview = useQuery({
    ...partyOverviewQuery(state.user?.id ?? 'anon', campaignId),
    // Shares the Party cache; when it is cold, read it once instead of polling every 10 s.
    refetchInterval: false,
    staleTime: 60_000,
  })
  return {
    reading: firstRead(overview),
    keyOf: (characterId: string | null | undefined) =>
      overview.data?.find((row) => row.id === characterId)?.class_key,
  }
}

/** The class's own emblem by character id. */
export function useClassEmblems(campaignId: string) {
  const { keyOf } = useClassKeys(campaignId)
  const emblemOf = useClassEmblemOf()
  return (characterId: string | null | undefined) => emblemOf(keyOf(characterId))
}

/** What a character without a portrait wears, by character id. */
export function useFaceEmblems(campaignId: string) {
  const { keyOf, reading } = useClassKeys(campaignId)
  const emblemOf = useFaceEmblemOf()
  return (characterId: string | null | undefined) => emblemOf(keyOf(characterId), reading)
}
