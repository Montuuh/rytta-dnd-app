import { useMemo } from 'react'
import { qrMatrix } from './qr-matrix'

/**
 * A QR code drawn as one SVG path. The light plate and the dark modules are fixed colours, not
 * theme tokens: scanners read dark on light, so the code looks the same in both themes and the
 * plate also carries the quiet zone. `label` names the picture for assistive technology.
 */
export function QrCode({
  value,
  size,
  label,
}: {
  value: string
  /** Rendered width and height in CSS pixels. */
  size: number
  label: string
}) {
  const matrix = useMemo(() => qrMatrix(value), [value])
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${matrix.size} ${matrix.size}`}
      shapeRendering="crispEdges"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={matrix.size} height={matrix.size} fill="#ffffff" />
      <path d={matrix.path} fill="#000000" />
    </svg>
  )
}
