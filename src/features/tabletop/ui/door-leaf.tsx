import { doorHeight, doorPad } from './map-art'

/** The longest a leaf grows before only its length does: a wide leaf is longer, not thicker. */
const single = 0.92

/** RYT-284: a painted door leaf along x from its hinge at the origin, seen from above. */
export function DoorLeaf({
  url,
  length,
  shown,
  onError,
}: {
  url: string
  length: number
  /** Appears with the map's other pictures. */
  shown: boolean
  onError?: () => void
}) {
  const height = doorHeight * Math.min(length, single)
  return (
    <image
      className="tt-prop-art"
      data-shown={shown}
      href={url}
      x={-doorPad * length}
      y={-height / 2}
      width={length * (1 + doorPad * 2)}
      height={height}
      preserveAspectRatio="none"
      pointerEvents="none"
      onError={onError}
    />
  )
}
