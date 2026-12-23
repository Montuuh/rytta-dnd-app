import type { ReactNode } from 'react'
import type { PaperKind } from '../domain/shows'

export type ShowSheetProps = {
  opened: boolean
  onClose: () => void
  /** The row "Del Álbum", which belongs to Crónicas and comes made. */
  album: ReactNode
  onWrite: (paper: PaperKind) => void
  onPhoto: (file: File) => void
}

/** RYT-266 (M3): something new to show, from Inicio. Not drawn yet. */
export function ShowSheet(_props: ShowSheetProps): ReactNode {
  return null
}
