import { fold } from './chronicle'
import { tenth, zoneAt, type Point } from './threads'

export type Box = { x: number; y: number; width: number; height: number }

export type OrbitPerson = {
  id: string
  /** The zone the person belongs to (see zoneForArrange), or null. */
  zone: string | null
  /** Played by someone at the table (person.played_by not blank). */
  party: boolean
  /** Mark size in px: 44, 58 or 76. */
  mark: number
}

export type OrbitInput = {
  people: OrbitPerson[]
  zones: (Box & { id: string })[]
  threads: { from: string; to: string }[]
  plots: { id: string; people: string[] }[]
  /** Where the centre zone's centre lands, so the map does not jump. */
  anchor: Point
  /** Node width in px (132 today). */
  nodeWidth: number
}

export type OrbitResult = {
  /** Top-left corners, rounded with tenth(). */
  people: Map<string, Point>
  zones: Map<string, Box>
  plots: Map<string, Point>
  /** The centre zone id. */
  centre: string | null
}

/** A person's slot: room for a label of two lines under the mark, brick-offset on odd rows. */
const slotWidth = 212
const slotHeight = 128
/** Room left and right of the people in a zone (labels run 39 px past a node). */
const padX = 64
/** Room above the first row for the zone's name (the label hangs 16 px below the top edge). */
const padTop = 72
/** Room under the last row, after the mark and its two-line label. */
const padBottom = 24
const labelHeight = 44
const labelWidth = 210
/** Free space kept between two zones. */
const zoneGap = 72
/** A plot card, as the contract anchors it (x + 118, y + 40), with room for its text. */
const plotWidth = 236
const plotHeight = 120
const ellipse = 1.35
const exactPermutations = 8

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byId = <T extends { id: string }>(a: T, b: T) => compare(a.id, b.id)

/** What a person's mark and two-line label cover, from the node's top-left corner. */
const footprint = (at: Point, mark: number, nodeWidth: number): Box => ({
  x: at.x - (labelWidth - nodeWidth) / 2,
  y: at.y,
  width: labelWidth,
  height: mark + labelHeight,
})

/**
 * A person's zone for arranging: the zone their mark stands in, else the zone whose name matches
 * their `place` (accents and case ignored), else null. Repairs maps where everyone was pushed out
 * of their zones.
 */
export function zoneForArrange(
  mark: Point | null,
  place: string,
  zones: (Box & { id: string; name: string })[],
): string | null {
  if (mark) {
    const inside = zoneAt(zones, mark)
    if (inside) return inside.id
  }
  const wanted = fold(place.trim())
  if (!wanted) return null
  const named = zones
    .filter((zone) => fold(zone.name.trim()) === wanted)
    .sort((a, b) => compare(a.id, b.id))
  return named[0]?.id ?? null
}

/**
 * The party zone: the one holding most party members, ties broken by most threads (the thread
 * ends that touch its people) then by id; with no party member anywhere, the zone with most
 * threads; with no thread either, null. People without a zone and threads to unknown people are
 * ignored.
 */
export function partyZoneId(
  people: { id: string; zone: string | null; party: boolean }[],
  threads: { from: string; to: string }[],
): string | null {
  const zoneOf = new Map<string, string>()
  const members = new Map<string, number>()
  for (const person of people) {
    if (!person.zone) continue
    zoneOf.set(person.id, person.zone)
    members.set(person.zone, (members.get(person.zone) ?? 0) + (person.party ? 1 : 0))
  }
  const ends = new Map<string, number>()
  for (const thread of threads) {
    if (thread.from === thread.to) continue
    for (const id of [thread.from, thread.to]) {
      const zone = zoneOf.get(id)
      if (zone) ends.set(zone, (ends.get(zone) ?? 0) + 1)
    }
  }
  let best: string | null = null
  const better = (a: string, b: string) =>
    (members.get(a) ?? 0) - (members.get(b) ?? 0) ||
    (ends.get(a) ?? 0) - (ends.get(b) ?? 0) ||
    compare(b, a)
  for (const zone of members.keys()) if (!best || better(zone, best) > 0) best = zone
  if (!best) return null
  if ((members.get(best) ?? 0) === 0 && (ends.get(best) ?? 0) === 0) return null
  return best
}

/**
 * The zone Rearrange puts in the centre: the party zone, else the zone with most people (then
 * id); null without zones. People in a zone that is not listed count as in none.
 */
export function centreZoneId(
  people: { id: string; zone: string | null; party: boolean }[],
  zones: { id: string }[],
  threads: { from: string; to: string }[],
): string | null {
  const ids = new Set(zones.map((zone) => zone.id))
  const inZones = people.map((person) => ({
    ...person,
    zone: person.zone && ids.has(person.zone) ? person.zone : null,
  }))
  const party = partyZoneId(inZones, threads)
  if (party) return party
  const count = new Map<string, number>()
  for (const person of inZones)
    if (person.zone) count.set(person.zone, (count.get(person.zone) ?? 0) + 1)
  const sizeOf = (id: string) => count.get(id) ?? 0
  return (
    zones.map((zone) => zone.id).sort((a, b) => sizeOf(b) - sizeOf(a) || compare(a, b))[0] ?? null
  )
}

type Slot = { x: number; y: number }

/** The n slots of a brick grid nearest the origin: a compact, round blob. Deterministic. */
function slotsFor(n: number): Slot[] {
  const reach = Math.ceil(Math.sqrt(n)) + 2
  const all: (Slot & { d: number })[] = []
  for (let row = -reach; row <= reach; row++)
    for (let col = -reach; col <= reach; col++) {
      const x = col * slotWidth + (Math.abs(row) % 2 ? slotWidth / 2 : 0)
      const y = row * slotHeight
      all.push({ x, y, d: Math.hypot(x / slotWidth, y / slotHeight) })
    }
  all.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x)
  return all.slice(0, n).map(({ x, y }) => ({ x, y }))
}

const distance = (a: Slot, b: Slot) => Math.hypot((a.x - b.x) / slotWidth, (a.y - b.y) / slotHeight)

type Shape = {
  slots: Slot[]
  /** Slot extents. */
  min: Slot
  max: Slot
  centre: Slot
  width: number
  height: number
}

function shapeOf(n: number, nodeWidth: number, maxMark: number): Shape {
  const slots = slotsFor(n)
  const xs = slots.map((s) => s.x)
  const ys = slots.map((s) => s.y)
  const min = { x: Math.min(...xs), y: Math.min(...ys) }
  const max = { x: Math.max(...xs), y: Math.max(...ys) }
  return {
    slots,
    min,
    max,
    centre: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 },
    width: max.x - min.x + nodeWidth + 2 * padX,
    height: padTop + (max.y - min.y) + maxMark + labelHeight + padBottom,
  }
}

const separated = (a: Box, b: Box, gap: number) =>
  a.x + a.width + gap <= b.x ||
  b.x + b.width + gap <= a.x ||
  a.y + a.height + gap <= b.y ||
  b.y + b.height + gap <= a.y

const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** The cost of a circular order: threads between two zones times how far apart they sit. */
function ringCost(order: string[], tie: (a: string, b: string) => number) {
  const n = order.length
  let cost = 0
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const t = tie(order[i]!, order[j]!)
      if (t) cost += t * Math.min(j - i, n - (j - i))
    }
  return cost
}

/**
 * The circular order of the satellites that keeps tied zones side by side. `ids` arrive sorted by
 * their ties to the centre (then id); the first stays on top. Up to eight zones every order is
 * tried; beyond that, zones are inserted one by one where they cost least and then swapped.
 */
function ringOrder(ids: string[], tie: (a: string, b: string) => number) {
  if (ids.length <= 2) return ids
  const first = ids[0]!
  const rest = ids.slice(1)
  if (ids.length <= exactPermutations) {
    let best = ids
    let bestCost = Infinity
    const walk = (picked: string[], left: string[]) => {
      if (!left.length) {
        const order = [first, ...picked]
        const cost = ringCost(order, tie)
        if (cost < bestCost) {
          bestCost = cost
          best = order
        }
        return
      }
      left.forEach((id, index) =>
        walk([...picked, id], [...left.slice(0, index), ...left.slice(index + 1)]),
      )
    }
    walk([], rest)
    return best
  }
  let order = [first]
  for (const id of rest) {
    let bestAt = 1
    let bestCost = Infinity
    for (let at = 1; at <= order.length; at++) {
      const cost = ringCost([...order.slice(0, at), id, ...order.slice(at)], tie)
      if (cost < bestCost) {
        bestCost = cost
        bestAt = at
      }
    }
    order = [...order.slice(0, bestAt), id, ...order.slice(bestAt)]
  }
  let cost = ringCost(order, tie)
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (let i = 1; i < order.length; i++)
      for (let j = i + 1; j < order.length; j++) {
        const next = order.slice()
        ;[next[i], next[j]] = [next[j]!, next[i]!]
        const nextCost = ringCost(next, tie)
        if (nextCost < cost) {
          order = next
          cost = nextCost
          changed = true
        }
      }
    if (!changed) break
  }
  return order
}

/**
 * Lays the map out as orbits: the party zone in the centre, the other zones on one tight ring
 * around it (zones with many threads between them side by side, the one most tied to the party on
 * top), the most connected people of a satellite on the edge facing the centre and the most
 * connected of the centre zone in its middle. Pure and deterministic: the input order does not
 * matter, and running it again with the anchor on the centre zone's centre gives the same result.
 * Without zones everyone forms one compact blob around the anchor; people without a zone end up
 * outside every zone; plot cards sit by their people, clear of every zone and person.
 */
export function orbitLayout(input: OrbitInput): OrbitResult {
  const nodeWidth = input.nodeWidth
  const result: OrbitResult = {
    people: new Map(),
    zones: new Map(),
    plots: new Map(),
    centre: null,
  }
  const zoneIds = new Set(input.zones.map((zone) => zone.id))
  const people = input.people
    .map((person) => ({
      ...person,
      zone: person.zone && zoneIds.has(person.zone) ? person.zone : null,
    }))
    .sort(byId)
  const known = new Map(people.map((person) => [person.id, person]))
  const threads = input.threads.filter(
    (thread) => thread.from !== thread.to && known.has(thread.from) && known.has(thread.to),
  )
  const degree = new Map<string, number>()
  const partners = new Map<string, string[]>()
  for (const { from, to } of threads) {
    degree.set(from, (degree.get(from) ?? 0) + 1)
    degree.set(to, (degree.get(to) ?? 0) + 1)
    partners.set(from, [...(partners.get(from) ?? []), to])
    partners.set(to, [...(partners.get(to) ?? []), from])
  }
  const connected = (a: { id: string }, b: { id: string }) =>
    (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || compare(a.id, b.id)

  if (!input.zones.length) {
    placeBlob(people, input.anchor, nodeWidth, connected, result)
    placePlots(input, result, looseFeet(people, result, nodeWidth), input.anchor, nodeWidth)
    return result
  }

  // Who stands in which zone, and the threads between zones.
  const zones = input.zones.slice().sort(byId)
  const members = new Map<string, typeof people>()
  for (const zone of zones) members.set(zone.id, [])
  for (const person of people) if (person.zone) members.get(person.zone)!.push(person)
  const tied = new Map<string, number>()
  const tieKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const tie = (a: string, b: string) => tied.get(tieKey(a, b)) ?? 0
  for (const { from, to } of threads) {
    const a = known.get(from)!.zone
    const b = known.get(to)!.zone
    if (a && b && a !== b) tied.set(tieKey(a, b), tie(a, b) + 1)
  }

  const sizeOf = (id: string) => members.get(id)!.length
  const centre = centreZoneId(people, zones, threads)!
  result.centre = centre

  // Every zone's box, at the origin: tight around its slots, or its own size when empty.
  const shapes = new Map<string, Shape>()
  const sizes = new Map<string, { width: number; height: number }>()
  for (const zone of zones) {
    const list = members.get(zone.id)!
    if (list.length) {
      const shape = shapeOf(list.length, nodeWidth, Math.max(...list.map((p) => p.mark)))
      shapes.set(zone.id, shape)
      sizes.set(zone.id, { width: shape.width, height: shape.height })
    } else sizes.set(zone.id, { width: zone.width, height: zone.height })
  }

  // The ring: busy satellites ordered by their ties, empty ones last.
  const satellites = zones.map((zone) => zone.id).filter((id) => id !== centre)
  const tiedToCentre = (id: string) => tie(id, centre)
  const busy = satellites
    .filter((id) => sizeOf(id) > 0)
    .sort((a, b) => tiedToCentre(b) - tiedToCentre(a) || compare(a, b))
  const idle = satellites.filter((id) => sizeOf(id) === 0)
  const order = [...ringOrder(busy, tie), ...idle]

  const boxes = new Map<string, Box>()
  const centreSize = sizes.get(centre)!
  boxes.set(centre, {
    x: Math.round(input.anchor.x - centreSize.width / 2),
    y: Math.round(input.anchor.y - centreSize.height / 2),
    width: centreSize.width,
    height: centreSize.height,
  })
  const middle = centreOf(boxes.get(centre)!)
  order.forEach((id, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / order.length
    const dx = Math.cos(angle) * ellipse
    const dy = Math.sin(angle)
    const { width, height } = sizes.get(id)!
    for (let t = 0; ; t += 16) {
      const box = {
        x: Math.round(middle.x + dx * t - width / 2),
        y: Math.round(middle.y + dy * t - height / 2),
        width,
        height,
      }
      if ([...boxes.values()].every((other) => separated(box, other, zoneGap))) {
        boxes.set(id, box)
        break
      }
    }
  })
  for (const zone of zones) result.zones.set(zone.id, boxes.get(zone.id)!)

  // People inside their zone: the most connected facing the centre (in the centre zone, in the
  // middle of the zone).
  for (const zone of zones) {
    const list = members.get(zone.id)!.slice().sort(connected)
    const shape = shapes.get(zone.id)
    if (!shape) continue
    const box = boxes.get(zone.id)!
    let target = shape.centre
    if (zone.id !== centre) {
      const here = centreOf(box)
      const length = Math.hypot(middle.x - here.x, middle.y - here.y) || 1
      const ux = (middle.x - here.x) / length
      const uy = (middle.y - here.y) / length
      target = {
        x: shape.centre.x + ux * ((shape.max.x - shape.min.x) / 2 + slotWidth / 2),
        y: shape.centre.y + uy * ((shape.max.y - shape.min.y) / 2 + slotHeight / 2),
      }
    }
    const free = shape.slots
      .slice()
      .sort((a, b) => distance(a, target) - distance(b, target) || a.y - b.y || a.x - b.x)
    list.forEach((person, index) => {
      const slot = free[index]!
      result.people.set(person.id, {
        x: tenth(box.x + padX + slot.x - shape.min.x),
        y: tenth(box.y + padTop + slot.y - shape.min.y),
      })
    })
  }

  placeLoners(people, partners, boxes, middle, nodeWidth, connected, result)
  placePlots(
    input,
    result,
    [...boxes.values(), ...looseFeet(people, result, nodeWidth)],
    middle,
    nodeWidth,
  )
  return result
}

/** The footprints of the people placed outside every zone, which plot cards keep clear of. */
function looseFeet(people: OrbitPerson[], result: OrbitResult, nodeWidth: number): Box[] {
  return people.flatMap((person) => {
    const at = person.zone ? undefined : result.people.get(person.id)
    return at ? [footprint(at, person.mark, nodeWidth)] : []
  })
}

/** No zones at all: one compact blob around the anchor, the most connected in the middle. */
function placeBlob(
  people: OrbitPerson[],
  anchor: Point,
  nodeWidth: number,
  connected: (a: { id: string }, b: { id: string }) => number,
  result: OrbitResult,
) {
  if (!people.length) return
  const shape = shapeOf(people.length, nodeWidth, Math.max(...people.map((p) => p.mark)))
  const slots = shape.slots
    .slice()
    .sort((a, b) => distance(a, shape.centre) - distance(b, shape.centre) || a.y - b.y || a.x - b.x)
  people
    .slice()
    .sort(connected)
    .forEach((person, index) => {
      const slot = slots[index]!
      result.people.set(person.id, {
        x: tenth(anchor.x + slot.x - shape.centre.x - nodeWidth / 2),
        y: tenth(anchor.y + slot.y - shape.centre.y - person.mark / 2),
      })
    })
}

/** People with no zone: near their partners' side of the map, or in a row under everything. */
function placeLoners(
  people: OrbitPerson[],
  partners: Map<string, string[]>,
  boxes: Map<string, Box>,
  middle: Point,
  nodeWidth: number,
  connected: (a: { id: string }, b: { id: string }) => number,
  result: OrbitResult,
) {
  const loners = people.filter((person) => !person.zone)
  if (!loners.length) return
  const markCentre = (id: string): Point | null => {
    const at = result.people.get(id)
    const mark = people.find((person) => person.id === id)?.mark ?? 0
    return at ? { x: at.x + nodeWidth / 2, y: at.y + mark / 2 } : null
  }
  const obstacles: Box[] = [...boxes.values()]
  const rowOnes: typeof loners = []
  for (const person of loners) {
    let sx = 0
    let sy = 0
    for (const other of partners.get(person.id) ?? []) {
      const at = markCentre(other)
      if (!at) continue
      const length = Math.hypot(at.x - middle.x, at.y - middle.y) || 1
      sx += (at.x - middle.x) / length
      sy += (at.y - middle.y) / length
    }
    if (Math.hypot(sx, sy) < 1e-6) {
      rowOnes.push(person)
      continue
    }
    const angle = Math.atan2(sy, sx)
    const dx = Math.cos(angle) * ellipse
    const dy = Math.sin(angle)
    for (let t = 0; ; t += 24) {
      const at = {
        x: tenth(middle.x + dx * t - nodeWidth / 2),
        y: tenth(middle.y + dy * t - person.mark / 2),
      }
      const feet = footprint(at, person.mark, nodeWidth)
      if (obstacles.every((other) => separated(feet, other, 24))) {
        result.people.set(person.id, at)
        obstacles.push(feet)
        break
      }
    }
  }
  if (!rowOnes.length) return
  const left = Math.min(...obstacles.map((box) => box.x))
  const right = Math.max(...obstacles.map((box) => box.x + box.width))
  const bottom = Math.max(...obstacles.map((box) => box.y + box.height))
  const columns = Math.max(4, Math.floor((right - left) / slotWidth))
  rowOnes.sort(connected).forEach((person, index) => {
    result.people.set(person.id, {
      x: tenth(left + (index % columns) * slotWidth + (slotWidth - nodeWidth) / 2),
      y: tenth(bottom + zoneGap + Math.floor(index / columns) * slotHeight),
    })
  })
}

/**
 * Plot cards at the centroid of their people's marks, moved to the nearest spot clear of every
 * zone, of the people outside the zones and of the cards already placed (preferring straight outward from the map's centre).
 * Plots whose people are not placed are left out.
 */
function placePlots(
  input: OrbitInput,
  result: OrbitResult,
  taken: Box[],
  middle: Point,
  nodeWidth: number,
) {
  const marks = new Map(input.people.map((person) => [person.id, person.mark]))
  const obstacles = taken.slice()
  const directions = 16
  for (const plot of input.plots.slice().sort(byId)) {
    let sx = 0
    let sy = 0
    let count = 0
    for (const id of new Set(plot.people)) {
      const at = result.people.get(id)
      if (!at) continue
      sx += at.x + nodeWidth / 2
      sy += at.y + (marks.get(id) ?? 0) / 2
      count++
    }
    if (!count) continue
    const centroid = { x: sx / count, y: sy / count }
    const card = (c: Point): Box => ({
      x: c.x - plotWidth / 2,
      y: c.y - 40,
      width: plotWidth,
      height: plotHeight,
    })
    const away =
      Math.hypot(centroid.x - middle.x, centroid.y - middle.y) < 1
        ? -Math.PI / 2
        : Math.atan2(centroid.y - middle.y, centroid.x - middle.x)
    let best: { t: number; at: Point } | null = null
    for (let d = 0; d < directions; d++) {
      const angle = away + (d * 2 * Math.PI) / directions
      for (let t = 0; !best || t < best.t; t += 24) {
        const at = {
          x: centroid.x + Math.cos(angle) * t,
          y: centroid.y + Math.sin(angle) * t,
        }
        if (obstacles.every((box) => separated(card(at), box, 16))) {
          if (!best || t < best.t) best = { t, at }
          break
        }
      }
    }
    const at = best!.at
    result.plots.set(plot.id, { x: tenth(at.x - 118), y: tenth(at.y - 40) })
    obstacles.push(card(at))
  }
}
