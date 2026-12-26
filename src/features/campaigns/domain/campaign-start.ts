import { z } from 'zod'

/** RYT-246: the start record of a campaign created with the new flow (get_campaign_start). */
export const campaignStartSchema = z.object({
  /** Items the basic set brought in at creation. */
  starter_count: z.number().int().min(0),
  /** How many of them are still in the storeroom (not archived). */
  starter_live: z.number().int().min(0),
  /** `open` shows the storeroom notice; `undone` after Deshacer. */
  starter_notice: z.enum(['open', 'closed', 'undone']),
  /** The DM hid "Prepara tu mesa" (stored per campaign, for every DM). */
  prep_hidden: z.boolean(),
  /** Items in the storeroom, archived ones left out. */
  storeroom_live: z.number().int().min(0),
  /** A chronicle session exists or an encounter has left draft. */
  session_started: z.boolean(),
})
export type CampaignStart = z.infer<typeof campaignStartSchema>
/** Null: the campaign was created before RYT-246 (or without any of its arguments). */
export const campaignStartResultSchema = campaignStartSchema.nullable()

export const startChanges = ['close_notice', 'hide_prep'] as const
export type StartChange = (typeof startChanges)[number]

/** What undo_starter_items answers: the result of set_items_archived on the recorded items. */
export const starterUndoSchema = z.object({
  changed_count: z.number().int().min(0).default(0),
  unchanged_count: z.number().int().min(0).default(0),
  archived_listings: z.number().int().min(0).default(0),
})
export type StarterUndo = z.infer<typeof starterUndoSchema>

/** Why a start action failed; each value has a `start.error.<reason>` text. */
export type StartReason = 'open-orders' | 'forbidden' | 'unavailable'
export class CampaignStartError extends Error {
  readonly reason: StartReason
  constructor(reason: StartReason) {
    super(reason)
    this.reason = reason
  }
}
/** Maps a database error message of the start RPCs to a typed reason. */
export function startReason(message: string): StartReason {
  if (message.includes('Open orders')) return 'open-orders'
  if (message.includes('Forbidden')) return 'forbidden'
  return 'unavailable'
}

/** A stable cache key for a content choice: the same packs and categories in any order. */
export function chosenKey(chosen: readonly { pack: string; category: string }[]): string {
  return chosen
    .map((entry) => `${entry.pack.toLowerCase()}:${entry.category}`)
    .sort()
    .join(',')
}
