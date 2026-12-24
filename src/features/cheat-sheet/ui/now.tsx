import type { ComponentType, RefObject } from 'react'

export type NowProps = {
  userId: string
  campaignId: string
  /** The leaf that scrolls: what grows above the reader is taken back from it. */
  scroller: RefObject<HTMLElement | null>
}

/** What is going on in the fight, over the actions. Null until it is built. */
export const Now: ComponentType<NowProps> | null = null
