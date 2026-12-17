import { factionSlot, fold, type Membership, type Person } from './chronicle'
import { palette, type Point, type Thread, type Zone } from './threads'

export type Box = { x: number; y: number; width: number; height: number }

/** Where a member stands with their faction at an episode. */
export type MemberState =
  { state: 'in' } | { state: 'later'; from: number } | { state: 'left'; until: number }

/**
 * A faction on the map (ADR 068 decision 5): the frame around its members, the banner on the
 * frame's top edge where its threads end, and who belongs to it at the episode.
 */
export type FactionFrame = {
  faction: Person
  colour: string
  /** The zone named like the faction, which is its frame; null when the frame is computed. */
  zoneId: string | null
  /** The frame drawn around the members when no zone is the frame; null without placed members. */
  box: Box | null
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

/** A faction's colour: its zone's, else one of the map's colours chosen by its name. */
export const factionColour = (name: string, zone: Zone | undefined) =>
  zone?.colour ?? palette[factionSlot(name) % palette.length]!

const inside = (box: Box, point: Point) =>
  point.x >= box.x &&
  point.x <= box.x + box.width &&
  point.y >= box.y &&
  point.y <= box.y + box.height

/**
 * The factions of the map at an episode. `spots` are people's top-left corners and `markOf` their
 * mark's size; a person node is `nodeWidth` wide with its name below the mark.
 */
export function factionFrames({
  people,
  memberships,
  zones,
  spots,
  episode,
  nodeWidth,
  markOf,
  pad = 56,
}: {
  people: Person[]
  memberships: Membership[]
  zones: Zone[]
  spots: Map<string, Point>
  episode: number
  nodeWidth: number
  markOf: (personId: string) => number
  pad?: number
}): FactionFrame[] {
  const byFaction = new Map<string, Map<string, Membership[]>>()
  for (const m of memberships) {
    const members = byFaction.get(m.faction_id) ?? new Map<string, Membership[]>()
    members.set(m.person_id, [...(members.get(m.person_id) ?? []), m])
    byFaction.set(m.faction_id, members)
  }
  return people
    .filter((p) => p.kind === 'faction')
    .map((faction) => {
      const zone = zones.find((z) => fold(z.name.trim()) === fold(faction.name.trim()))
      const members = [...(byFaction.get(faction.id) ?? new Map<string, Membership[]>())]
        .filter(([id]) => spots.has(id))
        .map(([personId, spans]) => ({ personId, at: memberState(spans, episode)! }))
        .filter((m) => m.at !== null)
      let box: Box | null = null
      if (!zone && members.length > 0) {
        const inNow = members.filter((m) => m.at.state === 'in')
        const framed = inNow.length > 0 ? inNow : members
        const rects = framed.map(({ personId }) => {
          const at = spots.get(personId)!
          return { x: at.x, y: at.y, right: at.x + nodeWidth, bottom: at.y + markOf(personId) + 40 }
        })
        const x = Math.min(...rects.map((r) => r.x)) - pad
        const y = Math.min(...rects.map((r) => r.y)) - pad
        box = {
          x,
          y,
          width: Math.max(...rects.map((r) => r.right)) + pad - x,
          height: Math.max(...rects.map((r) => r.bottom)) + pad - y,
        }
      }
      const frame = zone ?? box
      const own = spots.get(faction.id)
      const banner = frame
        ? { x: frame.x + frame.width / 2, y: frame.y }
        : own
          ? { x: own.x + nodeWidth / 2, y: own.y }
          : null
      return {
        faction,
        colour: factionColour(faction.name, zone),
        zoneId: zone?.id ?? null,
        box,
        banner,
        members,
      }
    })
}

/** The members a frame shows dimmed: not in the faction at the episode but standing in its frame. */
export function dimmedMembers(
  frame: FactionFrame,
  zones: Zone[],
  centreOf: (personId: string) => Point | undefined,
) {
  const box = frame.zoneId ? zones.find((z) => z.id === frame.zoneId) : frame.box
  const out = new Map<string, MemberState>()
  if (!box) return out
  for (const { personId, at } of frame.members) {
    const centre = centreOf(personId)
    if (at.state !== 'in' && centre && inside(box, centre)) out.set(personId, at)
  }
  return out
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
