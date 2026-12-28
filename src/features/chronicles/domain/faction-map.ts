import { factionSlot, fold, type Membership, type Person } from './chronicle'
import { framePad } from './orbit-layout'
import { palette, type Point, type Thread, type Zone } from './threads'

export type Box = { x: number; y: number; width: number; height: number }

/** Where a member stands with their faction at an episode. */
export type MemberState =
  { state: 'in' } | { state: 'later'; from: number } | { state: 'left'; until: number }

/** The one faction whose frame a person stands in, and how they stand with it at the episode. */
export type Home = { faction: string; at: MemberState }

/**
 * A faction's part of the map (RYT-274, F1 A): the only frames there are. Its box goes around the
 * people whose home it is; from afar it is a card.
 */
export type Area = Box & {
  id: string
  /** Null for the card that counts, from afar, whoever is in no faction (F2 A). */
  faction: string | null
  name: string
  colour: string
  /** Nobody of it stands on the map: only its banner shows up close. */
  empty: boolean
}

/**
 * A faction on the map (ADR 068 decision 5): its colour, the banner on its frame's top edge where
 * its threads end, and who belongs to it at the episode.
 */
export type FactionFrame = {
  faction: Person
  colour: string
  area: Area | null
  /** The middle of the banner's top edge; null when the faction is nowhere on the map. */
  banner: Point | null
  /** Every member with a spot on the map, and how they stand at the episode. */
  members: { personId: string; at: MemberState }[]
}

/** How a member stands at an episode: the membership that holds, else the nearest one. */
export function memberState(spans: Membership[], episode: number): MemberState | null {
  if (spans.length === 0) return null
  if (
    spans.some(
      (m) => m.from_episode <= episode && (m.until_episode === null || episode < m.until_episode),
    )
  )
    return { state: 'in' }
  const later = spans
    .filter((m) => m.from_episode > episode)
    .sort((a, b) => a.from_episode - b.from_episode)
  if (later[0]) return { state: 'later', from: later[0].from_episode }
  const left = spans
    .filter((m) => m.until_episode !== null && m.until_episode <= episode)
    .sort((a, b) => b.until_episode! - a.until_episode!)
  return left[0] ? { state: 'left', until: left[0].until_episode! } : null
}

/**
 * Each faction's colour: that of the zone the table once drew with its name, else one of the map's
 * colours by its name; the next free one while there are, so two factions do not look the same.
 */
export function factionColours(
  factions: Pick<Person, 'id' | 'name'>[],
  zones: Pick<Zone, 'name' | 'colour'>[],
): Map<string, string> {
  const colours = new Map<string, string>()
  const taken = new Set<string>()
  const give = (id: string, colour: string) => {
    colours.set(id, colour)
    taken.add(colour.toLowerCase())
  }
  const sorted = factions
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
  const waiting = sorted.filter((faction) => {
    const zone = zones.find((z) => fold(z.name.trim()) === fold(faction.name.trim()))
    if (zone) give(faction.id, zone.colour)
    return !zone
  })
  for (const faction of waiting) {
    const slot = factionSlot(faction.name)
    const free = palette.map((_, i) => palette[(slot + i) % palette.length]!)
    give(faction.id, free.find((colour) => !taken.has(colour)) ?? free[0]!)
  }
  return colours
}

/**
 * Everyone's home at an episode: the main faction they are in; without one, the last they left, else
 * the next they join, so someone who goes keeps their place on the map. A faction nobody has joined
 * yet is nobody's home, unless `ahead` asks for the whole story (Rearrange, which places everyone).
 */
export function homesAt(
  people: Pick<Person, 'id' | 'kind'>[],
  memberships: Membership[],
  episode: number,
  ahead = false,
): Map<string, Home> {
  const begun = new Set(
    memberships.filter((m) => ahead || m.from_episode <= episode).map((m) => m.faction_id),
  )
  const factions = new Set(
    people.filter((p) => p.kind === 'faction' && begun.has(p.id)).map((p) => p.id),
  )
  const spans = new Map<string, Map<string, Membership[]>>()
  for (const m of memberships) {
    if (!factions.has(m.faction_id)) continue
    const of = spans.get(m.person_id) ?? new Map<string, Membership[]>()
    of.set(m.faction_id, [...(of.get(m.faction_id) ?? []), m])
    spans.set(m.person_id, of)
  }
  const rank = { in: 0, left: 1, later: 2 }
  // Among the same: the main one, then the latest left or the earliest joined, then the id.
  const when = (at: MemberState) =>
    at.state === 'left' ? -at.until : at.state === 'later' ? at.from : 0
  const homes = new Map<string, Home>()
  for (const person of people) {
    if (person.kind === 'faction') continue
    const options = [...(spans.get(person.id) ?? [])].map(([faction, list]) => ({
      faction,
      at: memberState(list, episode)!,
      main: list.some((m) => m.main),
    }))
    options.sort(
      (a, b) =>
        rank[a.at.state] - rank[b.at.state] ||
        Number(b.main) - Number(a.main) ||
        when(a.at) - when(b.at) ||
        (a.faction < b.faction ? -1 : 1),
    )
    if (options[0]) homes.set(person.id, { faction: options[0].faction, at: options[0].at })
  }
  return homes
}

export const areaId = (factionId: string) => `area-${factionId}`
export const looseAreaId = 'area-none'

/** Room around the people of a frame, the same Rearrange leaves (orbit-layout.ts). */
const pad = { x: framePad.x, top: framePad.top, bottom: framePad.bottom + framePad.label }
/** What a faction with nobody on the map takes from afar. */
export const emptyArea = { width: 264, height: 150 }

/**
 * The factions of the map at an episode. `spots` are top-left corners and `markOf` a mark's size; a
 * person node is `nodeWidth` wide with its name below the mark.
 */
export function factionFrames({
  people,
  memberships,
  homes,
  colours,
  spots,
  episode,
  nodeWidth,
  markOf,
}: {
  people: Person[]
  memberships: Membership[]
  homes: ReadonlyMap<string, Home>
  colours: ReadonlyMap<string, string>
  spots: ReadonlyMap<string, Point>
  episode: number
  nodeWidth: number
  markOf: (personId: string) => number
}): FactionFrame[] {
  const byFaction = new Map<string, Map<string, Membership[]>>()
  for (const m of memberships) {
    const members = byFaction.get(m.faction_id) ?? new Map<string, Membership[]>()
    members.set(m.person_id, [...(members.get(m.person_id) ?? []), m])
    byFaction.set(m.faction_id, members)
  }
  const here = new Set(people.map((p) => p.id))
  return people
    .filter((p) => p.kind === 'faction')
    .map((faction) => {
      const colour = colours.get(faction.id) ?? palette[0]
      const members = [...(byFaction.get(faction.id) ?? new Map<string, Membership[]>())]
        .filter(([id]) => spots.has(id) && here.has(id))
        .map(([personId, spans]) => ({ personId, at: memberState(spans, episode)! }))
      const rects = members
        .filter(({ personId }) => homes.get(personId)?.faction === faction.id)
        .map(({ personId }) => {
          const at = spots.get(personId)!
          return { x: at.x, y: at.y, right: at.x + nodeWidth, bottom: at.y + markOf(personId) }
        })
      // One that nobody has joined yet waits for its episode, off the map.
      const waits =
        byFaction.has(faction.id) &&
        ![...byFaction.get(faction.id)!.values()].flat().some((m) => m.from_episode <= episode)
      const own = waits ? undefined : spots.get(faction.id)
      let box: Box | null = null
      if (rects.length > 0) {
        const x = Math.min(...rects.map((r) => r.x)) - pad.x
        const y = Math.min(...rects.map((r) => r.y)) - pad.top
        box = {
          x,
          y,
          width: Math.max(...rects.map((r) => r.right)) + pad.x - x,
          height: Math.max(...rects.map((r) => r.bottom)) + pad.bottom - y,
        }
      } else if (own)
        box = { x: own.x + nodeWidth / 2 - emptyArea.width / 2, y: own.y, ...emptyArea }
      // Everyone in it stands in another frame: its banner hangs over the first of them.
      const guest = !waits && members[0] ? spots.get(members[0].personId) : undefined
      return {
        faction,
        colour,
        area: box && {
          id: areaId(faction.id),
          faction: faction.id,
          name: faction.name,
          colour,
          empty: rects.length === 0,
          ...box,
        },
        banner: box
          ? { x: box.x + box.width / 2, y: box.y }
          : guest
            ? { x: guest.x + nodeWidth / 2, y: guest.y - pad.top }
            : null,
        members,
      }
    })
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * F2 A: where the card of whoever is in no faction lies from afar: the free place nearest to the
 * middle of them, clear of every frame. Null when everyone has a faction, or none has.
 */
export function looseArea(loose: Point[], areas: Area[], name: string): Area | null {
  if (loose.length === 0 || areas.length === 0) return null
  const size = { width: 360, height: 220 }
  const gap = 60
  const middle = {
    x: loose.reduce((sum, p) => sum + p.x, 0) / loose.length,
    y: loose.reduce((sum, p) => sum + p.y, 0) / loose.length,
  }
  const left = Math.min(...areas.map((a) => a.x)) - size.width - gap
  const right = Math.max(...areas.map((a) => a.x + a.width)) + gap
  const top = Math.min(...areas.map((a) => a.y)) - size.height - gap
  const bottom = Math.max(...areas.map((a) => a.y + a.height)) + gap
  let best: { box: Box; far: number } | null = null
  const steps = 24
  for (let i = 0; i <= steps; i++)
    for (let j = 0; j <= steps; j++) {
      const box = {
        x: Math.round(left + ((right - left) * i) / steps),
        y: Math.round(top + ((bottom - top) * j) / steps),
        ...size,
      }
      const roomy = {
        x: box.x - gap,
        y: box.y - gap,
        width: size.width + 2 * gap - 1,
        height: size.height + 2 * gap - 1,
      }
      if (areas.some((area) => overlap(roomy, area))) continue
      const far = Math.hypot(box.x + size.width / 2 - middle.x, box.y + size.height / 2 - middle.y)
      if (!best || far < best.far) best = { box, far }
    }
  return (
    best && {
      id: looseAreaId,
      faction: null,
      name,
      colour: looseColour,
      empty: true,
      ...best.box,
    }
  )
}
/** Neither of the map's colours: nobody's. */
const looseColour = '#a99c8a'

/**
 * A place for something new near `from`, clear of every frame with the banner over it and of the
 * people around: the nearest, looking outwards.
 */
export function clearSpot(
  from: Point,
  size: { width: number; height: number },
  areas: Area[],
  taken: Point[],
): Point {
  const reach = 70
  const free = (x: number, y: number) => {
    const box = { x: x - 24, y: y - 24, width: size.width + 48, height: size.height + 48 }
    return (
      areas.every(
        (area) =>
          area.faction === null ||
          !overlap(box, { ...area, y: area.y - reach, height: area.height + reach }),
      ) && taken.every((p) => !overlap(box, { x: p.x, y: p.y, width: 132, height: 110 }))
    )
  }
  for (let ring = 0; ring < 80; ring++)
    for (let turn = 0; turn < (ring ? 16 : 1); turn++) {
      const angle = (turn * Math.PI) / 8
      const x = Math.round(from.x + Math.cos(angle) * ring * 60)
      const y = Math.round(from.y + Math.sin(angle) * ring * 60)
      if (free(x, y)) return { x, y }
    }
  return from
}

/**
 * F5 A: whether the frames get in each other's way, as on a map placed by hand by something else:
 * two of them overlap, or someone stands in a frame that is not theirs.
 */
export function framesCross(
  areas: Area[],
  marks: { id: string; at: Point }[],
  homes: ReadonlyMap<string, Home>,
) {
  const drawn = areas.filter((area) => !area.empty)
  return (
    drawn.some((a, i) => drawn.slice(i + 1).some((b) => overlap(a, b))) ||
    marks.some(({ id, at }) =>
      drawn.some(
        (area) =>
          area.faction !== homes.get(id)?.faction &&
          overlap(area, { x: at.x, y: at.y, width: 1, height: 1 }),
      ),
    )
  )
}

/** A folded faction's threads with the outside, merged per other end and kind. */
export type MergedThread = { key: string; other: string; kindId: string; threads: Thread[] }

/**
 * Folding a faction (P3 A): threads between its members disappear, threads between a member and
 * the outside merge per other end and kind onto the faction, and the rest stay as they are.
 */
export function foldThreads(threads: Thread[], factionId: string, members: Set<string>) {
  const kept: Thread[] = []
  const merged = new Map<string, MergedThread>()
  for (const thread of threads) {
    const fromIn = members.has(thread.from_person)
    const toIn = members.has(thread.to_person)
    if (fromIn && toIn) continue
    if (!fromIn && !toIn) {
      kept.push(thread)
      continue
    }
    const other = fromIn ? thread.to_person : thread.from_person
    if (other === factionId) continue
    const key = `${factionId}|${other}|${thread.kind_id}`
    const entry = merged.get(key) ?? { key, other, kindId: thread.kind_id, threads: [] }
    entry.threads.push(thread)
    merged.set(key, entry)
  }
  return { kept, merged: [...merged.values()] }
}
