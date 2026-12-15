import { describe, expect, it } from 'vitest'
import {
  orbitLayout,
  partyZoneId,
  zoneForArrange,
  type Box,
  type OrbitInput,
  type OrbitPerson,
  type OrbitResult,
} from './orbit-layout'
import { fixturePeople, fixtureThreads, fixtureZones } from './orbit-layout.fixture'

const nodeWidth = 132
const party = 'El grupo'

const realInput = (): OrbitInput => ({
  people: fixturePeople.map(([id, , zone]) => ({
    id,
    zone,
    party: zone === party,
    mark: 58,
  })),
  zones: fixtureZones.map((id, i) => ({ id, x: i * 37, y: i * 11, width: 900, height: 600 })),
  threads: fixtureThreads.map(([from, to]) => ({ from, to })),
  plots: [
    { id: 'plot-a', people: ['0660', '715b'] },
    { id: 'plot-b', people: ['178c', 'de61', 'c917'] },
  ],
  anchor: { x: 0, y: 0 },
  nodeWidth,
})

const markCentre = (out: OrbitResult, person: OrbitPerson) => {
  const at = out.people.get(person.id)!
  return { x: at.x + nodeWidth / 2, y: at.y + person.mark / 2 }
}
const inside = (box: Box, p: { x: number; y: number }) =>
  p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height
const apart = (a: Box, b: Box, gap: number) =>
  a.x + a.width + gap <= b.x ||
  b.x + b.width + gap <= a.x ||
  a.y + a.height + gap <= b.y ||
  b.y + b.height + gap <= a.y
const bounds = (out: OrbitResult) => {
  const xs: number[] = []
  const ys: number[] = []
  for (const b of out.zones.values()) {
    xs.push(b.x, b.x + b.width)
    ys.push(b.y, b.y + b.height)
  }
  for (const p of out.people.values()) {
    xs.push(p.x, p.x + nodeWidth)
    ys.push(p.y, p.y + 58)
  }
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/** The invariants every layout keeps. */
function expectSound(input: OrbitInput, out: OrbitResult) {
  expect(out.people.size).toBe(input.people.length)
  const zones = [...out.zones.entries()]
  for (const [i, [, a]] of zones.entries())
    for (const [, b] of zones.slice(i + 1)) expect(apart(a, b, 72)).toBe(true)
  const known = new Set(input.zones.map((z) => z.id))
  for (const person of input.people) {
    const centre = markCentre(out, person)
    const own = person.zone && known.has(person.zone) ? person.zone : null
    for (const [id, box] of out.zones) expect(inside(box, centre)).toBe(id === own)
  }
  const feet = input.people.map((person) => {
    const at = out.people.get(person.id)!
    return { x: at.x - 39, y: at.y, width: 210, height: person.mark + 44 }
  })
  for (const [i, a] of feet.entries())
    for (const b of feet.slice(i + 1)) expect(apart(a, b, 0)).toBe(true)
  for (const at of out.plots.values()) {
    const card = { x: at.x, y: at.y, width: 236, height: 120 }
    for (const box of out.zones.values()) expect(apart(card, box, 0)).toBe(true)
    for (const box of feet) expect(apart(card, box, 0)).toBe(true)
  }
}

const shuffled = <T>(list: T[]) =>
  list
    .map((item, i) => [item, (i * 7919) % 13] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([item]) => item)
    .reverse()

describe('orbitLayout on the real record', () => {
  const input = realInput()
  const out = orbitLayout(input)

  it('puts the party zone in the centre, on the anchor', () => {
    expect(out.centre).toBe(party)
    const box = out.zones.get(party)!
    expect(box.x + box.width / 2).toBeCloseTo(0, 0)
    expect(box.y + box.height / 2).toBeCloseTo(0, 0)
  })

  it('keeps the zone most tied to the party on top', () => {
    const centre = out.zones.get(party)!
    const top = out.zones.get('La Mano Hundida y el puerto')!
    expect(top.y + top.height).toBeLessThan(centre.y)
    for (const [id, box] of out.zones) {
      if (id === party || id === 'La Mano Hundida y el puerto') continue
      expect(box.y + box.height / 2).toBeGreaterThan(top.y + top.height / 2)
    }
  })

  it('sits Celia on the edge of her zone nearest the centre', () => {
    const centre = out.zones.get(party)!
    const middle = { x: centre.x + centre.width / 2, y: centre.y + centre.height / 2 }
    const far = (id: string) => {
      const person = input.people.find((p) => p.id === id)!
      const at = markCentre(out, person)
      return Math.hypot(at.x - middle.x, at.y - middle.y)
    }
    const mates = input.people.filter((p) => p.zone === 'Eryndor').map((p) => far(p.id))
    expect(far('0660')).toBe(Math.min(...mates))
  })

  it('keeps everyone in their zone, nothing overlapping, and stays compact', () => {
    expectSound(input, out)
    const size = bounds(out)
    expect(size.width).toBeLessThanOrEqual(2600)
    expect(size.height).toBeLessThanOrEqual(2000)
    console.info(
      `orbit layout of the real record: ${Math.round(size.width)} x ${Math.round(size.height)}`,
    )
  })

  it('puts the most connected of the centre zone in its middle', () => {
    const box = out.zones.get(party)!
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const members = input.people.filter((p) => p.zone === party)
    const degree = (id: string) => fixtureThreads.filter(([a, b]) => a === id || b === id).length
    const best = members
      .slice()
      .sort((a, b) => degree(b.id) - degree(a.id) || (a.id < b.id ? -1 : 1))[0]!
    const at = markCentre(out, best)
    const worst = Math.max(
      ...members.map((m) =>
        Math.hypot(markCentre(out, m).x - middle.x, markCentre(out, m).y - middle.y),
      ),
    )
    expect(Math.hypot(at.x - middle.x, at.y - middle.y)).toBeLessThan(worst)
  })

  it('is the same for shuffled input and for its own output', () => {
    const again = orbitLayout({
      ...input,
      people: shuffled(input.people),
      zones: shuffled(input.zones),
      threads: shuffled(input.threads),
      plots: shuffled(input.plots),
    })
    for (const [id, at] of out.people) expect(again.people.get(id)).toEqual(at)
    for (const [id, box] of out.zones) expect(again.zones.get(id)).toEqual(box)
    for (const [id, at] of out.plots) expect(again.plots.get(id)).toEqual(at)

    const centre = out.zones.get(party)!
    const rerun = orbitLayout({
      ...input,
      zones: input.zones.map((z) => ({ id: z.id, ...out.zones.get(z.id)! })),
      anchor: { x: centre.x + centre.width / 2, y: centre.y + centre.height / 2 },
    })
    for (const [id, at] of out.people) expect(rerun.people.get(id)).toEqual(at)
    for (const [id, box] of out.zones) expect(rerun.zones.get(id)).toEqual(box)
    for (const [id, at] of out.plots) expect(rerun.plots.get(id)).toEqual(at)
  })
})

describe('orbitLayout edge cases', () => {
  const person = (id: string, zone: string | null, partyFlag = false, mark = 58): OrbitPerson => ({
    id,
    zone,
    party: partyFlag,
    mark,
  })
  const base = (over: Partial<OrbitInput>): OrbitInput => ({
    people: [],
    zones: [],
    threads: [],
    plots: [],
    anchor: { x: 500, y: 300 },
    nodeWidth,
    ...over,
  })

  it('handles an empty map', () => {
    const out = orbitLayout(base({}))
    expect(out.people.size).toBe(0)
    expect(out.centre).toBeNull()
  })

  it('makes one compact blob without zones, the most connected in the middle', () => {
    const people = Array.from({ length: 9 }, (_, i) => person(`p${i}`, null))
    const threads = [1, 2, 3, 4].map((i) => ({ from: 'p5', to: `p${i}` }))
    const input = base({ people, threads })
    const out = orbitLayout(input)
    expect(out.centre).toBeNull()
    const hub = markCentre(out, people[5]!)
    expect(hub.x).toBeCloseTo(500, 0)
    expect(hub.y).toBeCloseTo(300, 0)
    expect(bounds(out).width).toBeLessThan(900)
    expect(new Set([...out.people.values()].map((p) => `${p.x},${p.y}`)).size).toBe(9)
  })

  it('handles one zone, people without a zone and unknown zones', () => {
    const input = base({
      zones: [{ id: 'z', x: 0, y: 0, width: 300, height: 300 }],
      people: [
        person('a', 'z'),
        person('b', 'z'),
        person('c', null),
        person('d', 'gone'),
        person('e', null),
      ],
      threads: [
        { from: 'a', to: 'c' },
        { from: 'b', to: 'c' },
      ],
      plots: [
        { id: 'pl', people: ['a', 'b'] },
        { id: 'none', people: ['ghost'] },
      ],
    })
    const out = orbitLayout(input)
    expect(out.centre).toBe('z')
    expectSound(input, out)
    expect(out.plots.has('pl')).toBe(true)
    expect(out.plots.has('none')).toBe(false)
  })

  it('takes the zone with most threads as the centre when nobody is in the party', () => {
    const input = base({
      zones: ['a', 'b', 'c'].map((id) => ({ id, x: 0, y: 0, width: 400, height: 300 })),
      people: [person('1', 'a'), person('2', 'b'), person('3', 'b'), person('4', 'c')],
      threads: [
        { from: '2', to: '3' },
        { from: '2', to: '4' },
        { from: '3', to: '1' },
      ],
    })
    const out = orbitLayout(input)
    expect(out.centre).toBe('b')
    expectSound(input, out)
  })

  it('keeps the size of an empty zone and puts it on the ring after the others', () => {
    const input = base({
      zones: [
        { id: 'a', x: 0, y: 0, width: 400, height: 300 },
        { id: 'b', x: 0, y: 0, width: 400, height: 300 },
        { id: 'empty', x: 5, y: 5, width: 321, height: 222 },
      ],
      people: [person('1', 'a', true), person('2', 'b')],
      threads: [{ from: '1', to: '2' }],
    })
    const out = orbitLayout(input)
    expect(out.zones.get('empty')).toMatchObject({ width: 321, height: 222 })
    expectSound(input, out)
  })

  it('stays fast and sound for 200 people in 12 zones', () => {
    let seed = 7
    const next = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n)
    const zones = Array.from({ length: 12 }, (_, i) => ({
      id: `z${i}`,
      x: 0,
      y: 0,
      width: 800,
      height: 600,
    }))
    const people = Array.from({ length: 200 }, (_, i) =>
      person(
        `p${String(i).padStart(3, '0')}`,
        i % 40 === 0 ? null : `z${next(12)}`,
        i < 6,
        [44, 58, 76][next(3)],
      ),
    )
    const threads = Array.from({ length: 300 }, () => ({
      from: people[next(200)]!.id,
      to: people[next(200)]!.id,
    }))
    const plots = Array.from({ length: 30 }, (_, i) => ({
      id: `plot${String(i).padStart(2, '0')}`,
      people: [people[next(200)]!.id, people[next(200)]!.id],
    }))
    const input = base({ zones, people, threads, plots })
    const started = performance.now()
    const out = orbitLayout(input)
    const took = performance.now() - started
    console.info(`orbit layout, 200 people / 12 zones: ${took.toFixed(1)} ms`)
    expect(took).toBeLessThan(200)
    expectSound(input, out)
  })
})

describe('partyZoneId', () => {
  const people = [
    { id: 'a', zone: 'x', party: true },
    { id: 'b', zone: 'y', party: true },
    { id: 'c', zone: 'y', party: false },
    { id: 'd', zone: null, party: true },
  ]
  it('picks most party members, then most threads, then the lowest id', () => {
    expect(partyZoneId(people, [])).toBe('x')
    expect(partyZoneId(people, [{ from: 'b', to: 'c' }])).toBe('y')
    expect(partyZoneId([...people, { id: 'e', zone: 'y', party: true }], [])).toBe('y')
  })
  it('falls back to the zone with most threads, else null', () => {
    const none = people.map((p) => ({ ...p, party: false }))
    expect(
      partyZoneId(none, [
        { from: 'c', to: 'a' },
        { from: 'c', to: 'b' },
      ]),
    ).toBe('y')
    expect(partyZoneId(none, [])).toBeNull()
    expect(partyZoneId([], [])).toBeNull()
  })
})

describe('zoneForArrange', () => {
  const zones = [
    { id: 'big', name: 'Orvannis', x: 0, y: 0, width: 1000, height: 1000 },
    { id: 'small', name: 'El Puerto', x: 100, y: 100, width: 200, height: 200 },
  ]
  it('prefers the zone the mark stands in, the smallest one', () => {
    expect(zoneForArrange({ x: 150, y: 150 }, 'Orvannis', zones)).toBe('small')
    expect(zoneForArrange({ x: 800, y: 800 }, 'El puerto', zones)).toBe('big')
  })
  it('falls back to the place name, accents and case ignored', () => {
    expect(zoneForArrange({ x: 5000, y: 5000 }, ' ORVÁNNIS ', zones)).toBe('big')
    expect(zoneForArrange(null, 'el puerto', zones)).toBe('small')
  })
  it('is null when nothing matches', () => {
    expect(zoneForArrange(null, '', zones)).toBeNull()
    expect(zoneForArrange(null, 'Nowhere', zones)).toBeNull()
  })
})
