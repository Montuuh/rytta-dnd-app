import type { ComponentType } from 'react'

export type LeafMineProps = {
  userId: string | null
  /** Null where no campaign can be read: only the names are there. */
  campaignId: string | null
  /** The leaf is in sight. */
  active: boolean
}

/** The DM's own leaf. Its name is offered from `leafKeys` once it is built. */
export const LeafMine: ComponentType<LeafMineProps> | null = null
