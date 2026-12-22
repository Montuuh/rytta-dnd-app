import { pickByKey } from '@/shared/ui/art-url'
import { campaignCovers, type Campaign, type CampaignCover } from '../domain/campaign'

/** The order the derived covers are picked in: changing it repaints older campaigns. */
export const derivedCovers = [
  'forest',
  'mountains',
  'coast',
  'desert',
  'underdark',
  'frost',
  'swamp',
  'city',
] as const satisfies readonly CampaignCover[]

/** The cover the campaign stores; null while nobody has chosen one. */
export const storedCover = (campaign: Pick<Campaign, 'cover'>) =>
  campaignCovers.find((cover) => cover === campaign.cover) ?? null

/** One campaign's painting on its own. The hub may shift a derived one so neighbours differ. */
export const campaignPainting = (campaign: Pick<Campaign, 'id' | 'cover'>): CampaignCover =>
  storedCover(campaign) ?? pickByKey(campaign.id, derivedCovers)

/**
 * The painting My campaigns draws for each campaign of the list, in its order: the stored cover, or
 * a derived one, stable for its id, that never repeats the two before it (the grid's neighbours).
 */
export function hubPaintings(
  campaigns: readonly Pick<Campaign, 'id' | 'cover'>[],
): CampaignCover[] {
  const picked: number[] = []
  return campaigns.map((campaign) => {
    let index = pickByKey(
      campaign.id,
      derivedCovers.map((_, at) => at),
    )
    while (picked.slice(-2).includes(index)) index = (index + 1) % derivedCovers.length
    picked.push(index)
    return storedCover(campaign) ?? derivedCovers[index]!
  })
}

/** What the hub draws, or would draw, for one campaign of the list with this cover (null: none). */
export function hubPainting(
  campaigns: readonly Pick<Campaign, 'id'>[],
  { id, cover }: Pick<Campaign, 'id' | 'cover'>,
): CampaignCover {
  const at = campaigns.findIndex((campaign) => campaign.id === id)
  const derived = hubPaintings(campaigns.map((campaign) => ({ id: campaign.id, cover: null })))
  return storedCover({ cover }) ?? derived[at] ?? campaignPainting({ id, cover })
}
