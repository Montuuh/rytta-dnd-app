import type { ReactNode } from 'react'
import type { ShowContent } from '../domain/shows'

export type PaperProps = {
  content: ShowContent
  /** The picture of a poster or a story card. */
  src?: string | null
  size: 'full' | 'thumb' | 'table'
  /** Letters 1.4 times larger, reflowed. */
  large?: boolean
}

/** RYT-266 (M4): a letter, a note, a poster or a story card, always real text. Not drawn yet. */
export function Paper(_props: PaperProps): ReactNode {
  return null
}
