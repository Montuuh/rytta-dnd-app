import type { HpTone } from '../domain/party'
import './hp-meter.css'

/** The life line: hit points and temporary hit points over the tone of `hpTone`. Decorative:
 * the number always rides in the owner's accessible name. */
export function HpMeter({
  ratio,
  tempRatio,
  tone,
  className,
}: {
  ratio: number
  tempRatio: number
  tone: HpTone
  className?: string
}) {
  return (
    <span
      className={className ? `party-meter ${className}` : 'party-meter'}
      data-tone={tone}
      aria-hidden="true"
    >
      <span className="party-meter-hp" style={{ width: `${ratio}%` }} />
      {tempRatio > 0 && <span className="party-meter-temp" style={{ width: `${tempRatio}%` }} />}
    </span>
  )
}
