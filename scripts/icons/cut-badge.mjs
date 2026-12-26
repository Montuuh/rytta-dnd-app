// RYT-264: cuts public/icons/badge-96.png, the silhouette Android draws in its status bar, out of
// the app's emblem. Android keeps only the transparency, at about 24 points, so what is left is what
// still reads there: the compass's rim and its needle, traced on public/icons/icon-512.png.
//
//   node scripts/icons/cut-badge.mjs
import { writeFile } from 'node:fs/promises'
import { Image } from 'imagescript'

const emblem = 512
const centre = 256
const rim = { outer: 246, inner: 204 }
/** The needle: its two tips and its waist, a little wider than painted. */
const needle = [
  [334, 86],
  [290, 272],
  [172, 422],
  [222, 240],
]
const size = 96
const samples = 4

/** Inside when every side of the needle leaves the point on the same hand. */
const inNeedle = (x, y) =>
  needle.every(([ax, ay], at) => {
    const [bx, by] = needle[(at + 1) % needle.length]
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0
  })
const inside = (x, y) => {
  const far = Math.hypot(x - centre, y - centre)
  return (far >= rim.inner && far <= rim.outer) || inNeedle(x, y)
}

const badge = new Image(size, size)
const step = emblem / size / samples
for (let y = 0; y < size; y++)
  for (let x = 0; x < size; x++) {
    let hits = 0
    for (let sy = 0; sy < samples; sy++)
      for (let sx = 0; sx < samples; sx++)
        if (inside((x * samples + sx + 0.5) * step, (y * samples + sy + 0.5) * step)) hits++
    const alpha = Math.round((hits / samples ** 2) * 255)
    badge.bitmap.set([255, 255, 255, alpha], (y * size + x) * 4)
  }
await writeFile('public/icons/badge-96.png', await badge.encodePNG())
