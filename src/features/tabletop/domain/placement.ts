import { itemCells, roomAt, type Point } from './geometry'
import type { Item, Room, Scene } from './model'
import { isFlat } from './props'

// RYT-280, RYT-282: where tokens may stand, and how a side spreads over a room.

type Ground = Pick<Scene, 'cols' | 'rows' | 'rooms' | 'recipe'>

const key = (x: number, y: number) => `${x}:${y}`

/**
 * Whether the rooms of a map are all its floor. In a forest they are only the clearings: the rest is
 * ground too.
 */
export const walled = (scene: Ground) =>
  Boolean(scene.rooms?.length) && scene.recipe?.kind !== 'forest'

/** Whether a square is floor: inside a room or a passage, or anywhere on a map without walls. */
export function isFloor(scene: Ground, x: number, y: number) {
  if (x < 0 || y < 0 || x >= scene.cols || y >= scene.rows) return false
  return !walled(scene) || Boolean(roomAt(scene.rooms!, [x + 0.5, y + 0.5]))
}

/** The squares that tokens and furniture take. */
export function takenCells(items: readonly Item[], except: ReadonlySet<string> = new Set()) {
  const taken = new Set<string>()
  for (const item of items) {
    if (except.has(item.id)) continue
    if (item.kind === 'token' || (item.kind === 'prop' && !isFlat(item.data.prop)))
      for (const [x, y] of itemCells(item)) taken.add(key(x, y))
  }
  return taken
}

/** Whether a token of this space stands whole on floor. */
export function standsOnFloor(scene: Ground, item: Pick<Item, 'x' | 'y' | 'w' | 'h'>) {
  return itemCells(item).every(([x, y]) => isFloor(scene, x, y))
}

function roomCells(room: Room) {
  const cells: [number, number][] = []
  const seen = new Set<string>()
  for (const [x, y, w, h] of room.rects)
    for (let i = Math.floor(x); i < Math.ceil(x + w); i++)
      for (let j = Math.floor(y); j < Math.ceil(y + h); j++)
        if (!seen.has(key(i, j))) {
          seen.add(key(i, j))
          cells.push([i, j])
        }
  return cells
}

/** The middle of a room's floor (of its own squares, so it is inside an L too). */
export function roomMiddle(room: Room): Point {
  const cells = roomCells(room)
  if (!cells.length) return [0, 0]
  const mx = cells.reduce((sum, [x]) => sum + x + 0.5, 0) / cells.length
  const my = cells.reduce((sum, [, y]) => sum + y + 0.5, 0) / cells.length
  let best = cells[0]!
  let least = Infinity
  for (const cell of cells) {
    const d = Math.hypot(cell[0] + 0.5 - mx, cell[1] + 0.5 - my)
    if (d < least) [best, least] = [cell, d]
  }
  return [best[0] + 0.5, best[1] + 0.5]
}

export interface PlaceOptions {
  scene: Ground
  items: readonly Item[]
  /** The square the DM pointed at. */
  at: Point
  /** The space of each token, in squares, in order. */
  sizes: readonly number[]
  /** Together around the point (the party), or spread over the room (its enemies). */
  spread?: boolean
}

/**
 * A free place for each token: on floor, off the furniture and off each other. The room pointed at
 * fills first; what does not fit goes to the nearest floor. Null for a token with no place left.
 */
export function placeTokens({ scene, items, at, sizes, spread = false }: PlaceOptions) {
  const taken = takenCells(items)
  const room = scene.rooms?.length ? roomAt(scene.rooms, at) : undefined
  const inRoom = room ? new Set(roomCells(room).map(([x, y]) => key(x, y))) : null
  const cells: { x: number; y: number; d: number; inside: boolean }[] = []
  for (let x = 0; x < scene.cols; x++)
    for (let y = 0; y < scene.rows; y++)
      if (isFloor(scene, x, y))
        cells.push({
          x,
          y,
          d: Math.hypot(x + 0.5 - at[0], y + 0.5 - at[1]),
          inside: inRoom?.has(key(x, y)) ?? false,
        })
  cells.sort((a, b) => Number(b.inside) - Number(a.inside) || a.d - b.d || a.y - b.y || a.x - b.x)
  const chosen: Point[] = []
  const place = (size: number): [number, number] | null => {
    const s = Math.max(1, Math.ceil(size))
    const fits = (x: number, y: number) => {
      for (let i = 0; i < s; i++)
        for (let j = 0; j < s; j++)
          if (taken.has(key(x + i, y + j)) || !isFloor(scene, x + i, y + j)) return false
      return true
    }
    let best: [number, number] | null = null
    let far = -1
    for (const cell of cells) {
      // Spreading stays in the room: past it, the nearest place is enough.
      if (best && !cell.inside) break
      if (!fits(cell.x, cell.y)) continue
      if (!spread || !cell.inside) {
        best = [cell.x, cell.y]
        break
      }
      const middle: Point = [cell.x + s / 2, cell.y + s / 2]
      const gap = chosen.length
        ? Math.min(...chosen.map(([x, y]) => Math.hypot(x - middle[0], y - middle[1])))
        : // The first one stands where the DM pointed.
          1000 - cell.d
      // Two squares apart is spread enough: closer to the point wins after that.
      const score = Math.min(gap, chosen.length ? 2.5 : gap)
      if (score > far + 1e-9) [best, far] = [[cell.x, cell.y], score]
    }
    if (!best) return null
    for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) taken.add(key(best[0] + i, best[1] + j))
    chosen.push([best[0] + s / 2, best[1] + s / 2])
    return best
  }
  // The largest go first, while there is room for them; the answer keeps the order asked for.
  const spots: ([number, number] | null)[] = sizes.map(() => null)
  for (const i of sizes.map((_, n) => n).sort((a, b) => sizes[b]! - sizes[a]! || a - b))
    spots[i] = place(sizes[i]!)
  return spots
}

/** Where a party comes in: the stairs, the passage that reaches the map's edge, else the first room. */
export function entrancePoint(scene: Ground, items: readonly Item[]): Point {
  const stairs = items.find((item) => item.kind === 'prop' && item.data.prop === 'stairs')
  if (stairs) {
    const at: Point = [stairs.x + stairs.w / 2, stairs.y + stairs.h / 2]
    if (isFloor(scene, Math.floor(at[0]), Math.floor(at[1]))) return at
  }
  const edge = scene.rooms?.find((room) =>
    room.rects.some(
      ([x, y, w, h]) => x <= 0 || y <= 0 || x + w >= scene.cols || y + h >= scene.rows,
    ),
  )
  const first = edge ?? scene.rooms?.[0]
  return first ? roomMiddle(first) : [scene.cols / 2, scene.rows / 2]
}
