import type { Box } from './orbit-layout'

export type RingZone = Box & { id: string }

export type RingRoom = {
  /** The room the ring is drawn in, in screen px. */
  width: number
  height: number
  /** Kept clear at the top and at the bottom (the map's own controls). */
  top: number
  bottom: number
  /** A card's width, the same for every zone. */
  card: number
  /** Each card's height as drawn; a zone not measured yet counts as `fallback`. */
  heights: ReadonlyMap<string, number>
  fallback: number
  /** The least space between two cards. */
  gap: number
}

export type Ring = {
  /** Each zone's card centre, in px from the room's top left. */
  spots: Map<string, { x: number; y: number }>
  /** The height the cards need: more than the room's when they do not fit (it then scrolls). */
  height: number
}

/**
 * E1 C, the phone's far view: the zones as cards on a ring fitted to a narrow screen, not to
 * scale. The party's zone sits in the middle; every other zone goes above or below it, on the side
 * it lies towards on the map, so a card never covers the centre. On each side the zone lying most
 * straight up (or down) takes the outer middle; the others go in left and right pairs, the ones
 * lying most level with the party nearest to it. Rows share out the room left between them, so a
 * few zones spread into a ring and many stack and scroll.
 */
export function zoneRing(zones: RingZone[], party: string | null, room: RingRoom): Ring {
  const spots = new Map<string, { x: number; y: number }>()
  if (zones.length === 0) return { spots, height: room.height }
  const centreOf = (zone: Box) => ({ x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 })
  const middle = zones.find((zone) => zone.id === party) ?? null
  const origin = middle
    ? centreOf(middle)
    : {
        x: zones.reduce((sum, zone) => sum + centreOf(zone).x, 0) / zones.length,
        y: zones.reduce((sum, zone) => sum + centreOf(zone).y, 0) / zones.length,
      }
  const around = zones
    .filter((zone) => zone !== middle)
    .map((zone) => {
      const at = centreOf(zone)
      const dx = at.x - origin.x
      const dy = at.y - origin.y
      const length = Math.hypot(dx, dy)
      // A zone on the same spot as the centre goes above it.
      return { id: zone.id, cos: length ? dx / length : 0, sin: length ? dy / length : -1 }
    })
  const side = (above: boolean) =>
    around
      .filter((zone) => zone.sin <= 0 === above)
      // Most upright first; equal ones by id, so the ring never depends on the input order.
      .sort((a, b) => Math.abs(b.sin) - Math.abs(a.sin) || (a.id < b.id ? -1 : 1))

  type Row = { left?: string; centre?: string; right?: string }
  const rows = (arc: ReturnType<typeof side>) => {
    const out: Row[] = []
    const rest = [...arc]
    if (rest.length % 2 === 1) out.push({ centre: rest.shift()!.id })
    for (let i = 0; i < rest.length; i += 2) {
      const [a, b] = [rest[i]!, rest[i + 1]!]
      const [left, right] = a.cos < b.cos || (a.cos === b.cos && a.id < b.id) ? [a, b] : [b, a]
      out.push({ left: left.id, right: right.id })
    }
    return out
  }
  // Outermost first above; below, nearest the centre first.
  const order = [
    ...rows(side(true)),
    ...(middle ? [{ centre: middle.id }] : []),
    ...rows(side(false)).reverse(),
  ]

  const tall = (id: string | undefined) =>
    id === undefined ? 0 : (room.heights.get(id) ?? room.fallback)
  const heights = order.map((row) => Math.max(tall(row.left), tall(row.centre), tall(row.right)))
  const needed = heights.reduce((sum, h) => sum + h, 0) + room.gap * (order.length - 1)
  const free = room.height - room.top - room.bottom - needed
  const step = room.gap + (free > 0 && order.length > 1 ? free / (order.length - 1) : 0)
  // A single row, or rows with room to spare and nothing to share it with, sit in the middle.
  let y = room.top + (free > 0 && order.length === 1 ? free / 2 : 0)
  const half = room.card / 2
  const edge = Math.max(half, Math.min(room.width / 2, room.gap + half))
  order.forEach((row, i) => {
    const h = heights[i]!
    const cy = y + h / 2
    if (row.centre) spots.set(row.centre, { x: room.width / 2, y: cy })
    if (row.left) spots.set(row.left, { x: edge, y: cy })
    if (row.right) spots.set(row.right, { x: room.width - edge, y: cy })
    y += h + step
  })
  return { spots, height: Math.max(room.height, y - step + room.bottom) }
}

type Spot = { x: number; y: number }

/**
 * The line between two zones on the ring. One that ends at the party's zone runs straight; one
 * between two other zones bows away from the centre, as far out as its ends, so it reads round the
 * party instead of through it (as the tablet's far view draws it).
 */
export function ringLine(a: Spot, b: Spot, centre: Spot | null) {
  const straight = `M ${a.x} ${a.y} L ${b.x} ${b.y}`
  if (!centre) return straight
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  let dx = mid.x - centre.x
  let dy = mid.y - centre.y
  let length = Math.hypot(dx, dy)
  if (length < 1) {
    // The chord runs through the centre: bow to one side of it.
    dx = -(b.y - a.y)
    dy = b.x - a.x
    length = Math.hypot(dx, dy)
    if (length < 1) return straight
  }
  const ring =
    (Math.hypot(a.x - centre.x, a.y - centre.y) + Math.hypot(b.x - centre.x, b.y - centre.y)) / 2
  const reach = Math.max(Math.hypot(mid.x - centre.x, mid.y - centre.y), ring * 0.9)
  const peak = { x: centre.x + (dx / length) * reach, y: centre.y + (dy / length) * reach }
  // The control point that puts the curve's middle on the peak.
  const cx = 2 * peak.x - mid.x
  const cy = 2 * peak.y - mid.y
  return `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`
}
