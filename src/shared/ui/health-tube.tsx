import type { CSSProperties } from 'react'
import { healthParts, type HealthTone } from './health'
import './health-tube.css'

/**
 * Hit points as an enamel tube, only where the numbers are known. The tone is the owner's, from its
 * own bands. Full it stays quiet; critical, the enamel ends broken and the hollow is hatched, so it
 * is told without its colour. The numbers ride in the owner's text: without a `label` it is
 * decoration. `max={null}` keeps the place while the points are not known.
 */
export function HealthTube({
  current,
  max,
  temp = 0,
  tone = 'healthy',
  size = 'row',
  label,
  className,
}: {
  current: number
  max: number | null
  temp?: number
  tone?: HealthTone
  /** `line` under a face, `row` in a list, `card`, and `head` at the top of a sheet. */
  size?: 'line' | 'row' | 'card' | 'head'
  /** Its accessible name, where no text beside it says the points. */
  label?: string
  className?: string
}) {
  const parts = max === null ? null : healthParts(current, max, temp)
  const width = (share: number): CSSProperties => ({ width: `${share}%` })
  return (
    <span
      className={className ? `health-tube ${className}` : 'health-tube'}
      data-size={size}
      style={parts && parts.scale < 1 ? ({ '--scale': parts.scale } as CSSProperties) : undefined}
      data-tone={parts ? tone : undefined}
      data-full={parts?.full || undefined}
      data-empty={parts?.empty || undefined}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {parts && parts.points > 0 && (
        <span className="health-tube-points" style={width(parts.points)} />
      )}
      {parts && parts.temp > 0 && <span className="health-tube-temp" style={width(parts.temp)} />}
    </span>
  )
}
