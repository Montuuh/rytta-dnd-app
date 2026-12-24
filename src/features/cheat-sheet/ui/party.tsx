import type { ComponentType } from 'react'

export type PartyProps = {
  userId: string | null
  /** Null where no campaign can be read: the ruler stands without the party. */
  campaignId: string | null
  /** The leaf is in sight. */
  active: boolean
}

/** The ruler of difficulties with the party on it. Null until it is built: the leaf lists them. */
export const Party: ComponentType<PartyProps> | null = null
