import type { ReactNode } from 'react'
import type { Showable } from '@/shared/ui/show-context'
import type { PaperKind, ShowContent } from '../domain/shows'

/** A poster's picture: from the Album or from this device. */
export type PosterPicture = Showable | File | null

export type ComposeProps = {
  campaignId: string
  opened: boolean
  onClose: () => void
  /** The paper it opens on; without one, that of the draft. */
  paper?: PaperKind
  /** Chooses an Album picture for the poster; Crónicas offers it. */
  pickFromAlbum?: () => Promise<Showable | null>
  onDone: (content: ShowContent, picture: PosterPicture) => void
}

/** RYT-266 (M4): writing a letter, a note or a poster. Not drawn yet. */
export function Compose(_props: ComposeProps): ReactNode {
  return null
}
