import { describe, expect, it } from 'vitest'
import { generateMap, Grid, T, walkable, type GeneratorOptions } from './index'
import { isFlat } from '../props'

// RYT-283: dungeons and crypts use their table: more floor than before, rooms that are not all plain
// rectangles, and furniture that never closes a way.
const seeds = Array.from({ length: 24 }, (_, i) => i * 131 + 5)
const make = (
  kind: 'dungeon' | 'crypt' | 'cave',
  seed: number,
  extra: Partial<GeneratorOptions> = {},
) =>
  generateMap({
    kind,
    look: 'painted',
    cols: 37,
    rows: 21,
    seed,
    density: 'normal',
    secret: true,
    wide: false,
    ...extra,
  })
const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

function measure(map: ReturnType<typeof make>) {
  const { cols, rows } = map.options
  const floor = map.tiles.filter((t) => t !== T.rock).length / (cols * rows)
  const inside = map.tiles.filter((t) => t === T.floor).length
  const solid = new Set<string>()
  for (const p of map.props)
    if (!isFlat(p.prop))
      for (let x = Math.floor(p.x); x < Math.ceil(p.x + p.w); x++)
        for (let y = Math.floor(p.y); y < Math.ceil(p.y + p.h); y++) solid.add(`${x}:${y}`)
  return { floor, furniture: solid.size / inside, solid }
}

describe('fuller underground maps', () => {
  it.each(['dungeon', 'crypt', 'cave'] as const)(
    '%s: more floor, and furniture under a third of it',
    (kind) => {
      const all = seeds.map((seed) => measure(make(kind, seed)))
      expect(average(all.map((m) => m.floor))).toBeGreaterThan(
        // A cave keeps more of its rock than what somebody built.
        kind === 'cave' ? 0.35 : 0.4,
      )
      expect(Math.max(...all.map((m) => m.furniture))).toBeLessThan(1 / 3)
    },
  )

  it('has rooms that are not plain rectangles', () => {
    const odd = seeds.filter((seed) =>
      make('dungeon', seed).rooms.some((r) => {
        if (r.id.startsWith('pass-')) return false
        const xs = r.rects.map((q) => q[0])
        const width = Math.max(...r.rects.map((q) => q[0] + q[2])) - Math.min(...xs)
        const height =
          Math.max(...r.rects.map((q) => q[1] + q[3])) - Math.min(...r.rects.map((q) => q[1]))
        return r.rects.reduce((sum, q) => sum + q[2] * q[3], 0) < width * height
      }),
    )
    expect(odd.length).toBeGreaterThan(seeds.length / 2)
  })

  it.each(['dungeon', 'crypt'] as const)(
    '%s: every doorway leads to every room past the furniture',
    (kind) => {
      for (const seed of seeds) {
        const map = make(kind, seed)
        const { solid } = measure(map)
        const grid = new Grid(map.options.cols, map.options.rows)
        grid.tiles.set(map.tiles)
        const open = (x: number, y: number) => walkable(grid.get(x, y)) && !solid.has(`${x}:${y}`)
        const [first] = map.rooms.filter((r) => r.id.startsWith('pass-'))
        const start = first!.rects[0]!
        const seen = new Set([`${start[0]}:${start[1]}`])
        const queue: [number, number][] = [[start[0], start[1]]]
        for (let i = 0; i < queue.length; i++)
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const [x, y] = [queue[i]![0] + dx, queue[i]![1] + dy]
            if (!open(x, y) || seen.has(`${x}:${y}`)) continue
            seen.add(`${x}:${y}`)
            queue.push([x, y])
          }
        for (const room of map.rooms) {
          const cells = room.rects.flatMap(([x, y, w, h]) =>
            Array.from({ length: w * h }, (_, i) => `${x + (i % w)}:${y + Math.floor(i / w)}`),
          )
          expect(
            cells.some((c) => seen.has(c)),
            `${kind} ${seed} ${room.id}`,
          ).toBe(true)
        }
      }
    },
  )
})
