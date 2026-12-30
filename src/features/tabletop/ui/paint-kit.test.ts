import { describe, expect, it } from 'vitest'
import { generateMap, T, type Tile } from '../domain/generator'
import { torchSpots } from './paint-kit'

describe('wall torches (RYT-284)', () => {
  it('hang where no object stands over them, and dungeons still have some', () => {
    let hung = 0
    for (let seed = 1; seed <= 12; seed++) {
      const map = generateMap({
        kind: 'dungeon',
        look: 'painted',
        cols: 40,
        rows: 30,
        density: 'normal',
        secret: true,
        wide: false,
        seed,
      })
      const { cols, rows } = map.options
      const tile = (x: number, y: number): Tile =>
        x < 0 || y < 0 || x >= cols || y >= rows ? T.rock : (map.tiles[y * cols + x] as Tile)
      const spots = torchSpots(map, tile)
      hung += spots.length
      for (const [x, y, nx, ny] of spots) {
        const at = [x + nx * 0.5, y + ny * 0.5] as const
        for (const p of map.props) {
          const [w, h] = p.rotation % 180 ? [p.h, p.w] : [p.w, p.h]
          const over =
            Math.abs(at[0] - p.x - p.w / 2) < w / 2 && Math.abs(at[1] - p.y - p.h / 2) < h / 2
          expect(over, `${seed}: ${p.prop}`).toBe(false)
        }
      }
    }
    expect(hung / 12).toBeGreaterThan(5)
  })
})
