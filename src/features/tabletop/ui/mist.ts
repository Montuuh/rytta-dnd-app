// RYT-283: the mist over what the party has not seen. One tile of layered noise that joins itself on every
// side, drawn once by the browser and repeated as a pattern: it stays still and costs nothing to move.

const size = 512
/** Squares of the map that one tile covers. */
export const mistSquares = 24

/** A lattice of random values that repeats every `period` cells, smoothed between them. */
function lattice(period: number, seed: number) {
  const values = new Float32Array(period * period)
  let a = seed
  for (let i = 0; i < values.length; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    values[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const smooth = (v: number) => v * v * (3 - 2 * v)
  return (x: number, y: number) => {
    const fx = (((x % 1) + 1) % 1) * period
    const fy = (((y % 1) + 1) % 1) * period
    const [ix, iy] = [Math.floor(fx) % period, Math.floor(fy) % period]
    const [jx, jy] = [(ix + 1) % period, (iy + 1) % period]
    const [u, v] = [smooth(fx - Math.floor(fx)), smooth(fy - Math.floor(fy))]
    const top = values[iy * period + ix]! * (1 - u) + values[iy * period + jx]! * u
    const low = values[jy * period + ix]! * (1 - u) + values[jy * period + jx]! * u
    return top * (1 - v) + low * v
  }
}

/** How thick the mist is at a point of the tile (0 to 1). Each layer repeats with the tile. */
export function mistField() {
  const layers = [5, 11, 23, 47].map((period, i) => lattice(period, 41 + i * 97))
  const bend = [lattice(6, 7), lattice(7, 13)] as const
  const weights = [0.42, 0.3, 0.18, 0.1]
  return (x: number, y: number) => {
    // Bent by a slower field, the layers curl like smoke instead of lining up in blots.
    const u = x + (bend[0](x, y) - 0.5) * 0.12
    const v = y + (bend[1](x, y) - 0.5) * 0.12
    return layers.reduce((sum, layer, i) => sum + layer(u, v) * weights[i]!, 0)
  }
}

let tile: string | null = null

/** The tile as a picture, or null where a canvas cannot be drawn (the plain dark ground stands in). */
export function mistTile() {
  if (tile !== null) return tile || null
  tile = ''
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return null
  const picture = context.createImageData(size, size)
  const field = mistField()
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const thick = Math.min(1, Math.max(0, (field(x / size, y / size) - 0.3) / 0.45))
      const at = (y * size + x) * 4
      // From the night of the screen to a cold smoke, never light enough to compete with a room.
      picture.data[at] = 11 + thick * 24
      picture.data[at + 1] = 11 + thick * 23
      picture.data[at + 2] = 13 + thick * 27
      picture.data[at + 3] = 255
    }
  context.putImageData(picture, 0, 0)
  try {
    tile = canvas.toDataURL('image/png')
  } catch {
    // A browser that refuses to read a canvas keeps the plain ground.
  }
  return tile || null
}
