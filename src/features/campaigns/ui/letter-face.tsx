import type { CSSProperties } from 'react'
import { initialOf } from '../domain/invite-display'
import './letter-face.css'

/** The face of somebody who has no character here: the first letter of their name, drawn and not
 * written, because the name itself is in the text beside it. */
export function LetterFace({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <span
      className="letter-face"
      data-letter={initialOf(name)}
      style={{ '--face-size': `${size}px` } as CSSProperties}
      aria-hidden="true"
    />
  )
}
