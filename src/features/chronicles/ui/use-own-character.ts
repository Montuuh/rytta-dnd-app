import { useQuery } from '@tanstack/react-query'
import { characterRosterQuery, rosterOf } from '@/features/characters'
import { useChronicleAccess } from '../api'

/** The name of the character a Player has in play; null for the DM, or without one. */
export function useOwnCharacter() {
  const { campaign, userId, open } = useChronicleAccess()
  const roster = useQuery({
    ...characterRosterQuery(userId, campaign.id, userId),
    // Only its name is read: no need to ask again while the map is open.
    refetchInterval: false,
    enabled: open && campaign.role !== 'dm',
  })
  return rosterOf(roster.data ?? [], userId).active?.name ?? null
}
