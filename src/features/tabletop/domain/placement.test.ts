import { describe, expect, it } from 'vitest'
import { generateMap, sceneContent, type GeneratorOptions, type MapKind } from './generator'
import type { Item } from './model'
import {
  entrancePoint,
  isFloor,
  placeTokens,
  roomMiddle,
  standsOnFloor,
  takenCells,
} from './placement'
import { itemCells, roomAt } from './geometry'

const rooms = [
  { id: 'r1', rects: [[2, 2, 5, 4]] as [number, number, number, number][] },
  { id: 'r2', rects: [[12, 2, 6, 6]] as [number, number, number, number][] },
]
const scene = { cols: 24, rows: 14, rooms, recipe: null }
const prop = (kind: string, x: number, y: number) =>
  ({ id: `${kind}${x}${y}`, kind: 'prop', x, y, w: 1, h: 1, data: { prop: kind } }) as Item
const boxes = (spots: ([number, number] | null)[], sizes: number[]) =>
  spots.map((spot, i) => ({ x: spot![0], y: spot![1], w: sizes[i]!, h: sizes[i]! }))
const apart = (list: { x: number; y: number; w: number; h: number }[]) => {
  const cells = list.flatMap((b) => itemCells(b).map(([x, y]) => `${x}:${y}`))
  return new Set(cells).size === cells.length
}

describe('placing a side', () => {
  it('stands everybody on free floor of the chosen room, one per place', () => {
    const items = [prop('table', 14, 4), prop('rug', 13, 3)]
    const sizes = [1, 1, 2, 1, 1, 1]
    const spots = boxes(placeTokens({ scene, items, at: [14, 4], sizes, spread: true }), sizes)
    expect(apart(spots)).toBe(true)
    for (const spot of spots) {
      expect(roomAt(rooms, [spot.x + 0.5, spot.y + 0.5])?.id).toBe('r2')
      expect(standsOnFloor(scene, spot)).toBe(true)
      expect(itemCells(spot)).not.toContainEqual([14, 4])
    }
  })

  it('keeps the party together and spreads its enemies', () => {
    const sizes = [1, 1, 1, 1]
    const widest = (spread: boolean) => {
      const list = placeTokens({ scene, items: [], at: [15, 5], sizes, spread }) as number[][]
      return Math.min(
        ...list.flatMap((a, i) =>
          list.slice(i + 1).map((b) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)),
        ),
      )
    }
    expect(widest(false)).toBe(1)
    expect(widest(true)).toBeGreaterThanOrEqual(2)
  })

  it('goes on to the nearest floor when the room is full, and says who has no place', () => {
    const small = { cols: 8, rows: 4, recipe: null, rooms: [{ id: 'r1', rects: [[1, 1, 2, 1]] }] }
    const spots = placeTokens({
      scene: small as typeof scene,
      items: [],
      at: [1.5, 1.5],
      sizes: [1, 1, 1],
    })
    expect(spots.filter(Boolean)).toHaveLength(2)
    expect(spots[2]).toBeNull()
  })

  it('takes the whole map as floor where it has no walls', () => {
    const open = { cols: 10, rows: 10, rooms: [], recipe: null }
    expect(isFloor(open, 9, 9)).toBe(true)
    expect(isFloor(open, 10, 9)).toBe(false)
    expect(placeTokens({ scene: open, items: [], at: [5.5, 5.5], sizes: [1] })).toEqual([[5, 5]])
  })

  it('finds the middle of an L inside it', () => {
    const l = {
      id: 'l',
      rects: [
        [0, 0, 1, 9],
        [0, 8, 9, 1],
      ] as [number, number, number, number][],
    }
    const at = roomMiddle(l)
    expect(roomAt([l], at)).toBe(l)
  })

  it.each(['dungeon', 'crypt', 'cave', 'forest', 'tavern'] as MapKind[])(
    'puts a party and its enemies on the floor of a generated %s',
    (kind) => {
      for (let seed = 1; seed <= 12; seed++) {
        const options = {
          kind,
          look: 'painted',
          cols: 36,
          rows: 26,
          seed,
          density: 'normal',
          secret: false,
          wide: false,
        } as GeneratorOptions
        const content = sceneContent(generateMap(options))
        const map = { cols: 36, rows: 26, rooms: content.rooms, recipe: { kind } as never }
        const items = content.items.map((i, n) => ({ ...i, id: String(n) })) as Item[]
        const party = [1, 1, 1, 1]
        const first = boxes(
          placeTokens({ scene: map, items, at: entrancePoint(map, items), sizes: party }),
          party,
        )
        const foes = [2, 1, 1, 1, 1, 1]
        const room = content.rooms.filter((r) => r.id !== content.rooms[0]!.id)[0]!
        const second = boxes(
          placeTokens({
            scene: map,
            items: [
              ...items,
              ...first.map((b, n) => ({ ...b, id: `p${n}`, kind: 'token', data: {} }) as Item),
            ],
            at: roomMiddle(room),
            sizes: foes,
            spread: true,
          }),
          foes,
        )
        expect(apart([...first, ...second]), `${kind} ${seed}`).toBe(true)
        const taken = takenCells(items)
        for (const box of [...first, ...second]) {
          expect(standsOnFloor(map, box), `${kind} ${seed}`).toBe(true)
          for (const [x, y] of itemCells(box)) expect(taken.has(`${x}:${y}`)).toBe(false)
        }
      }
    },
  )
})
