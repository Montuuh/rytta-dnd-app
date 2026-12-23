import type { ReactNode } from 'react'
import type { ShowContent, ShownPicture } from '../domain/shows'

export type ShownViewerProps = {
  opened: boolean
  onClose: () => void
  /** The dialog's name: "Koka te lo enseña", or its date in "Mostrado". */
  title: string
  content: ShowContent
  /** Its file, which the viewer signs; null for words alone. */
  picture: ShownPicture | null
  /** A picture still on this device, in its place: how a poster will look before it is sent. */
  src?: string | null
  /** For a picture without words of its own. */
  alt?: string
  actions?: ReactNode
  onPrevious?: () => void
  onNext?: () => void
}

/** RYT-266: the curtain with what is shown, whole or on its paper. Not drawn yet. */
export function ShownViewer(_props: ShownViewerProps): ReactNode {
  return null
}
