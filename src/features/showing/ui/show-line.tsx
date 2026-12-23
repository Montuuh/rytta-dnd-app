import type { ReactNode } from 'react'

export type ShowLineProps = {
  by: string | null
  /** The campaign's name, when it is not the one on screen. */
  campaign: string | null
  onOpen: () => void
}

/** RYT-266 (M2): the line at the top for whoever was in the middle of something. Not drawn yet. */
export function ShowLine(_props: ShowLineProps): ReactNode {
  return null
}
