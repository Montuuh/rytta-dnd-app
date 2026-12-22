import { z } from 'zod'
import { campaignCovers, type CampaignCover } from './campaign'

/** null: the campaign stores no cover and shows the painting derived from its id. */
export const storedCoverSchema = z.enum(campaignCovers).nullable()

/** What set_campaign_cover answers: the stored cover and the one it replaced, for undo. */
export const coverChangeSchema = z.object({
  cover: storedCoverSchema,
  previous: storedCoverSchema,
})
export type CoverChange = z.infer<typeof coverChangeSchema>

/**
 * The request id of the change being made. Only the latest intent is remembered: asking again for
 * the same cover after a failure repeats its id, and anything else in between (another cover, a
 * success, the campaign's cover moving) forgets it, so an old answer is never replayed for a new
 * change.
 */
export function createCoverRequest(newId: () => string) {
  let open: { target: CampaignCover | null; id: string } | null = null
  return {
    idFor(target: CampaignCover | null) {
      if (!open || open.target !== target) open = { target, id: newId() }
      return open.id
    },
    forget() {
      open = null
    },
  }
}
