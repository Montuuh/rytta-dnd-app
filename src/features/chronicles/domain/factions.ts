import type { CastGroup, Membership, Person } from './chronicle'
import type { Thread } from './threads'

/**
 * A thread a person receives through a faction they belong to (ADR 068 decision 3). It is never
 * stored: it is the faction's thread, valid while both the thread and the membership are.
 */
export type InheritedThread = {
  /** Stable key: the faction thread and the member, plus the first episode of this piece. */
  key: string
  thread: Thread
  faction_id: string
  person_id: string
  /** The thread's other end (a person or another faction). */
  other_id: string
  from_episode: number
  /** The first episode it no longer holds; null while it still does. */
  until_episode: number | null
}

const open = Number.POSITIVE_INFINITY
type Span = { from: number; until: number }

/** Removes `cut` from `spans`, keeping the pieces before and after it. */
function subtract(spans: Span[], cut: Span): Span[] {
  return spans.flatMap((span) => {
    if (cut.until <= span.from || span.until <= cut.from) return [span]
    const pieces: Span[] = []
    if (span.from < cut.from) pieces.push({ from: span.from, until: cut.from })
    if (cut.until < span.until) pieces.push({ from: cut.until, until: span.until })
    return pieces
  })
}

const pairKey = (a: string, b: string, kind: string) => `${a}|${b}|${kind}`

/** Whether an entry is a faction. */
export const isFaction = (person: Pick<Person, 'kind'>) => person.kind === 'faction'

/**
 * Every thread the members of a faction receive through it. A member's own thread of the same kind
 * with the same other end wins in the episodes it holds (ADR 068 decision 4).
 */
export function inheritedThreads(
  threads: Thread[],
  memberships: Membership[],
  people: Pick<Person, 'id' | 'kind'>[],
): InheritedThread[] {
  const factions = new Set(people.filter(isFaction).map((p) => p.id))
  const members = new Map<string, Membership[]>()
  for (const m of memberships) members.set(m.faction_id, [...(members.get(m.faction_id) ?? []), m])
  const own = new Map<string, Span[]>()
  for (const t of threads) {
    const span = { from: t.from_episode, until: t.until_episode ?? open }
    for (const key of [
      pairKey(t.from_person, t.to_person, t.kind_id),
      pairKey(t.to_person, t.from_person, t.kind_id),
    ])
      own.set(key, [...(own.get(key) ?? []), span])
  }
  const out: InheritedThread[] = []
  for (const thread of threads) {
    const ends: [string, string][] = [
      [thread.from_person, thread.to_person],
      [thread.to_person, thread.from_person],
    ]
    for (const [faction, other] of ends) {
      if (!factions.has(faction)) continue
      for (const m of members.get(faction) ?? []) {
        if (m.person_id === other) continue
        const from = Math.max(thread.from_episode, m.from_episode)
        const until = Math.min(thread.until_episode ?? open, m.until_episode ?? open)
        if (from >= until) continue
        let spans: Span[] = [{ from, until }]
        for (const cut of own.get(pairKey(m.person_id, other, thread.kind_id)) ?? [])
          spans = subtract(spans, cut)
        for (const span of spans)
          out.push({
            key: `${thread.id}:${m.person_id}:${span.from}`,
            thread,
            faction_id: faction,
            person_id: m.person_id,
            other_id: other,
            from_episode: span.from,
            until_episode: span.until === open ? null : span.until,
          })
      }
    }
  }
  return out.sort(
    (a, b) =>
      a.person_id.localeCompare(b.person_id) ||
      a.from_episode - b.from_episode ||
      a.key.localeCompare(b.key),
  )
}

/** The members of a faction in an episode: joined at or before it and not yet gone. */
export function membersAt(memberships: Membership[], factionId: string, episode: number) {
  return memberships.filter(
    (m) =>
      m.faction_id === factionId &&
      m.from_episode <= episode &&
      (m.until_episode === null || episode < m.until_episode),
  )
}

/** The factions a person belongs to, the main one first. */
export function factionsOf(memberships: Membership[], personId: string) {
  return memberships
    .filter((m) => m.person_id === personId)
    .sort((a, b) => Number(b.main) - Number(a.main) || a.from_episode - b.from_episode)
}

/**
 * RYT-240: the cast grouped by faction at an episode. A person stands under every faction that
 * holds them then, the main one first; people in none go last, under `none`. Each faction keeps its
 * group, empty or not, so it can be opened.
 */
export function groupByFaction(
  people: Person[],
  factions: Person[],
  memberships: Membership[],
  episode: number,
  none: string,
): (CastGroup & { faction: Person | null })[] {
  const byId = new Map(people.map((p) => [p.id, p]))
  const placed = new Set<string>()
  const groups = factions
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((faction) => {
      const members = membersAt(memberships, faction.id, episode)
        .map((m) => byId.get(m.person_id))
        .filter((p): p is Person => p !== undefined)
      for (const p of members) placed.add(p.id)
      return {
        key: faction.id,
        label: faction.name,
        faction,
        people: [...new Set(members)].sort((a, b) => a.name.localeCompare(b.name)),
      }
    })
  const rest = people.filter((p) => !placed.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
  return rest.length > 0
    ? [...groups, { key: '\u0000none', label: none, faction: null, people: rest }]
    : groups
}
