import type { Json } from './database.generated.ts'

// Reviewed SQL contract for RYT-300 (20270311130000_campaign_changes): which parts of a campaign changed.
// 'Forbidden' for whoever is not an active member, and for an OAuth token.

export type ChangeFunctions = {
  /** → { [part]: { stamp, age } }: another stamp after any change, and the seconds since the last. */
  get_campaign_stamps: { Args: { target_campaign: string }; Returns: Json }
}
