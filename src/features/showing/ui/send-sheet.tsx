import type { ReactNode } from 'react'
import type { Showable } from '@/shared/ui/show-context'
import type { ShowContent } from '../domain/shows'

/** What is about to be shown: something new, with its picture if it has one, or a former one. */
export type Sending =
  | { content: ShowContent; picture: Showable | File | null; label: string }
  | { again: string; label: string }

export type SendSheetProps = {
  campaignId: string
  /** null: closed. */
  what: Sending | null
  onClose: () => void
  onSent?: () => void
}

/** RYT-266 (M3): to whom. Not drawn yet. */
export function SendSheet(_props: SendSheetProps): ReactNode {
  return null
}
