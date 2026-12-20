import { encode } from 'uqr'

/** Scanners need a margin of four light modules around the symbol (ISO/IEC 18004). */
export const QR_QUIET_ZONE = 4

export interface QrMatrix {
  /** Modules per side of the symbol, without the quiet zone. */
  modules: number
  /** Modules per side including the quiet zone: the SVG's viewBox. */
  size: number
  /** Dark modules as one SVG path in module units, one rectangle per horizontal run. */
  path: string
}

/** Encodes `value` with error correction M and lays out its dark modules inside the quiet zone. */
export function qrMatrix(value: string): QrMatrix {
  const { data, size: modules } = encode(value, { ecc: 'M', border: 0 })
  const parts: string[] = []
  data.forEach((row, y) => {
    let x = 0
    while (x < modules) {
      if (!row[x]) {
        x += 1
        continue
      }
      const start = x
      while (x < modules && row[x]) x += 1
      parts.push(`M${start + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h${x - start}v1h${start - x}z`)
    }
  })
  return { modules, size: modules + 2 * QR_QUIET_ZONE, path: parts.join('') }
}
