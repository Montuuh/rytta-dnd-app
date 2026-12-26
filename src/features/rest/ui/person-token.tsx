import { PartyFace } from '@/features/characters'
import { useCampaignPortraits } from '@/features/inventory'

/**
 * RYT-126 J4-22, RYT-272: one face for a person at the rest, in the campfire seats and in the list below:
 * the portrait, or the emblem of the class where there is none, as in the rest of the party.
 */
export function PersonToken({
  campaignId,
  characterId,
  name,
  size,
  viewable = false,
}: {
  campaignId: string
  characterId: string
  name: string
  size: number
  viewable?: boolean
}) {
  const portraits = useCampaignPortraits(campaignId)
  return (
    <PartyFace
      campaignId={campaignId}
      characterId={characterId}
      name={name}
      path={portraits.get(characterId) ?? null}
      size={size}
      viewable={viewable}
    />
  )
}
