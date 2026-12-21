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

/** RYT-246: the cover chosen at creation; null for campaigns created before it. */
export const storedCover = (campaign: Pick<Campaign, 'cover'>) =>
  campaignCovers.find((cover) => cover === campaign.cover) ?? null

/** One campaign's painting on its own. The hub may shift a derived one so neighbours differ. */
export const campaignPainting = (campaign: Pick<Campaign, 'id' | 'cover'>): CampaignCover =>
  storedCover(campaign) ?? pickByKey(campaign.id, derivedCovers)
