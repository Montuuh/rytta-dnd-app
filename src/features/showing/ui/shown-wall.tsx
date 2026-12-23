import type { ReactNode } from 'react'

export type ShownWallProps = {
  campaignId: string
  /** In the Player view, whose; null for whoever is signed in. */
  asPlayer: string | null
}

/** RYT-266 (M6): what has been shown and is kept. Not drawn yet. */
export function ShownWall(_props: ShownWallProps): ReactNode {
  return null
}
