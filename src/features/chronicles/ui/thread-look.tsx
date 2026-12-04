import type { ThreadKind } from '../domain/threads'
import { dashes, kindIconOf } from './thread-words'

/** The kind's mark: its icon, or a short sample of its line when it has none. */
export function KindMark({ kind, size = 16 }: { kind: ThreadKind; size?: number }) {
  if (kind.icon) {
    const Icon = kindIconOf[kind.icon]
    return <Icon size={size} color={kind.colour} aria-hidden="true" className="thr-kind-icon" />
  }
  return <LineSample kind={kind} />
}

/** A few centimetres of the kind's line, as the legend shows it. */
export function LineSample({ kind, width = 28 }: { kind: ThreadKind; width?: number }) {
  const stroke = kind.width + 1
  return (
    <svg
      width={width}
      height={12}
      viewBox={`0 0 ${width} 12`}
      aria-hidden="true"
      className="thr-sample"
    >
      {kind.stroke === 'double' ? (
        <>
          <line
            x1="1"
            x2={width - 1}
            y1="3.5"
            y2="3.5"
            stroke={kind.colour}
            strokeWidth={stroke * 0.7}
          />
          <line
            x1="1"
            x2={width - 1}
            y1="8.5"
            y2="8.5"
            stroke={kind.colour}
            strokeWidth={stroke * 0.7}
          />
        </>
      ) : (
        <line
          x1="1"
          x2={width - 1}
          y1="6"
          y2="6"
          stroke={kind.colour}
          strokeWidth={stroke}
          strokeDasharray={dashes(kind.stroke, stroke)}
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

