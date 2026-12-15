import { describe, expect, it } from 'vitest'

import { ringLine, zoneRing, type RingRoom, type RingZone } from './zone-ring'

const zone = (id: string, x: number, y: number, width = 200, height = 120): RingZone => ({
  id,
  x,
  y,
  width,
  height,
})

// The orbit after "Reordenar" in the test table, as the tablet shows it.
const record = [
  zone('mano', 278, 547, 190, 125),
  zone('misterios', 50, 657, 190, 90),
  zone('grupo', 263, 693, 221, 128),
  zone('orvannis', 506, 632, 249, 126),
  zone('mar', 103, 842, 249, 126),
  zone('eryndor', 397, 842, 279, 161),
]

const phone: RingRoom = {
  width: 340,
  height: 490,
  top: 12,
  bottom: 112,
  card: 156,
  heights: new Map([['mano', 82]]),
  fallback: 62,
  gap: 10,
}

type Card = { id: string; x: number; y: number; h: number }
const cards = (ring: ReturnType<typeof zoneRing>, room = phone): Card[] =>
  [...ring.spots].map(([id, at]) => ({ id, ...at, h: room.heights.get(id) ?? room.fallback }))
const overlap = (a: Card, b: Card, room = phone) =>
  Math.abs(a.x - b.x) < room.card && Math.abs(a.y - b.y) < (a.h + b.h) / 2

describe('zoneRing', () => {
  it('puts the party in the middle and every zone on its side of it', () => {
    const ring = zoneRing(record, 'grupo', phone)
    const at = (id: string) => ring.spots.get(id)!
    expect(at('grupo').x).toBe(170)
    expect(at('mano')).toMatchObject({ x: 170 })
    expect(at('mano').y).toBeLessThan(at('misterios').y)
    expect(at('misterios').x).toBeLessThan(170)
    expect(at('orvannis').x).toBeGreaterThan(170)
    expect(at('misterios').y).toBe(at('orvannis').y)
    for (const id of ['mano', 'misterios', 'orvannis']) expect(at(id).y).toBeLessThan(at('grupo').y)
    for (const id of ['mar', 'eryndor']) expect(at(id).y).toBeGreaterThan(at('grupo').y)
    expect(at('mar').x).toBeLessThan(at('eryndor').x)
  })

  it('fits the record on a phone: no card covers another, all inside the room', () => {
    const ring = zoneRing(record, 'grupo', phone)
    expect(ring.height).toBe(phone.height)
    const all = cards(ring)
    for (const a of all) {
      expect(a.x - phone.card / 2).toBeGreaterThanOrEqual(0)
      expect(a.x + phone.card / 2).toBeLessThanOrEqual(phone.width)
      expect(a.y - a.h / 2).toBeGreaterThanOrEqual(phone.top)
      expect(a.y + a.h / 2).toBeLessThanOrEqual(phone.height - phone.bottom + 0.001)
      for (const b of all) if (a !== b) expect(overlap(a, b)).toBe(false)
    }
  })

  it('stacks many zones without overlap and tells how tall they run', () => {
    const many = Array.from({ length: 13 }, (_, i) =>
      zone(`z${i}`, Math.cos(i) * 900, Math.sin(i) * 700),
    )
    const ring = zoneRing([...many, zone('party', -100, -60)], 'party', phone)
    expect(ring.spots.size).toBe(14)
    expect(ring.height).toBeGreaterThan(phone.height)
    const all = cards(ring)
    for (const a of all) for (const b of all) if (a !== b) expect(overlap(a, b)).toBe(false)
  })

  it('without a party zone rings the zones round their middle, with no card in the centre row', () => {
    const ring = zoneRing(
      [zone('n', 0, -500), zone('s', 0, 500), zone('w', -600, -10), zone('e', 600, -10)],
      null,
      phone,
    )
    expect(ring.spots.get('n')!.y).toBeLessThan(ring.spots.get('s')!.y)
    expect(ring.spots.get('w')!.x).toBeLessThan(ring.spots.get('e')!.x)
    const all = cards(ring)
    for (const a of all) for (const b of all) if (a !== b) expect(overlap(a, b)).toBe(false)
  })

  it('does not depend on the order the zones come in', () => {
    const a = zoneRing(record, 'grupo', phone)
    const b = zoneRing([...record].reverse(), 'grupo', phone)
    expect([...b.spots].sort()).toEqual([...a.spots].sort())
  })

  it('centres a lone zone and returns nothing for none', () => {
    expect(zoneRing([], null, phone).spots.size).toBe(0)
    const one = zoneRing([zone('only', 0, 0)], 'only', phone)
    expect(one.spots.get('only')).toEqual({ x: 170, y: 12 + (490 - 12 - 112) / 2 })
  })
})

describe('ringLine', () => {
  const centre = { x: 170, y: 240 }
  const curveMiddle = (d: string) => {
    const [ax, ay, cx, cy, bx, by] = d.replace(/[MQ]/g, '').trim().split(/\s+/).map(Number)
    return { x: (ax! + 2 * cx! + bx!) / 4, y: (ay! + 2 * cy! + by!) / 4 }
  }
  it('runs straight without a centre', () => {
    expect(ringLine({ x: 0, y: 0 }, { x: 10, y: 0 }, null)).toBe('M 0 0 L 10 0')
  })
  it('bows a line between two outer zones away from the party', () => {
    // Above-left to below-left: the chord passes near the centre, the curve's middle goes left.
    const d = ringLine({ x: 80, y: 120 }, { x: 80, y: 380 }, centre)
    expect(d).toMatch(/ Q /)
    const middle = curveMiddle(d)
    expect(middle.x).toBeLessThan(80)
    expect(Math.hypot(middle.x - centre.x, middle.y - centre.y)).toBeGreaterThan(80)
  })
  it('bows a chord through the centre to one side', () => {
    const middle = curveMiddle(ringLine({ x: 170, y: 60 }, { x: 170, y: 420 }, centre))
    expect(Math.abs(middle.x - centre.x)).toBeGreaterThan(100)
  })
})
