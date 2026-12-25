import type { ReactNode } from 'react'
import { signed } from '@/shared/lib/signed'
import { plateFigures } from './plate-figures'
import './plate-number.css'

/**
 * A number stamped on a plate, as initiative is: metal for the one whose turn it is, leather for the
 * rest. `word` says what the number is to whoever does not see the plate. `children` takes its place
 * while there is no number (an hourglass with its own name).
 */
export function PlateNumber({
  value,
  word,
  acting = false,
  withSign = false,
  size = 'row',
  children,
  className,
}: {
  value: number | null
  word: string
  acting?: boolean
  /** "+2" instead of "2", for what is added to a roll. */
  withSign?: boolean
  size?: 'small' | 'row' | 'large'
  children?: ReactNode
  className?: string
}) {
  const figures = value === null ? null : withSign ? signed(value) : plateFigures(value)
  return (
    <span
      className={className ? `plate-number ${className}` : 'plate-number'}
      data-size={size}
      data-acting={acting || undefined}
      data-long={(figures?.length ?? 0) > 2 || undefined}
      title={word}
    >
      {figures === null ? (
        (children ?? (
          <>
            <span className="visually-hidden">{word}</span>
            <span aria-hidden="true">–</span>
          </>
        ))
      ) : (
        <>
          <span className="visually-hidden">{word} </span>
          {figures}
        </>
      )}
    </span>
  )
}
