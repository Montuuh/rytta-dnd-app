import { z } from 'zod'
import { playerShelf, shelfSchema, type Held } from './shelf'

export const personShapes = ['circle', 'square', 'diamond', 'hexagon'] as const
export const statusValues = ['alive', 'dead', 'missing', 'other'] as const
export const certainties = ['confirmed', 'suspected', 'rumour'] as const
export type StatusValue = (typeof statusValues)[number]
export type Certainty = (typeof certainties)[number]

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()
export type Author = z.infer<typeof authorSchema>

/** A status or a milestone. A status holds from `from_episode` until, not including, `until_episode`. */
export const factSchema = z.object({
  id: z.uuid(),
  person_id: z.uuid(),
  kind: z.enum(['status', 'milestone']),
  status: z.enum(statusValues).nullable(),
  body: z.string(),
  certainty: z.enum(certainties),
  from_episode: z.number().int(),
  until_episode: z.number().int().nullable(),
  dm_only: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Fact = z.infer<typeof factSchema>

export const personKinds = ['person', 'faction'] as const
export type PersonKind = (typeof personKinds)[number]

export const personSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** RYT-238: a faction is a cast entry that people belong to (ADR 068). */
  kind: z.enum(personKinds).default('person'),
  aliases: z.array(z.string()),
  role: z.string(),
  /** RYT-219: who they are, in a few sentences. */
  description: z.string().default(''),
  faction: z.string(),
  place: z.string(),
  played_by: z.string(),
  shape: z.enum(personShapes),
  size: z.number().int(),
  first_episode: z.number().int().nullable(),
  dm_only: z.boolean(),
  archived: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
  /** The DM note; Players never receive it (null for them). */
  note: z.string().nullable(),
  /** RYT-009: an album picture the viewer may see; `removed` leaves a gap with its caption. */
  portrait: z
    .object({
      id: z.uuid(),
      thumb_path: z.string(),
      full_path: z.string(),
      caption: z.string(),
      removed: z.boolean(),
    })
    .nullable()
    .default(null),
  facts: z.array(factSchema),
})
export type Person = z.infer<typeof personSchema>

export const episodeSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  title: z.string(),
  played_on: z.string().nullable(),
  revision: z.number().int(),
})
export type Episode = z.infer<typeof episodeSchema>

/** RYT-238: a person belongs to a faction from one episode until, not including, another. */
export const membershipSchema = z.object({
  id: z.uuid(),
  person_id: z.uuid(),
  faction_id: z.uuid(),
  from_episode: z.number().int(),
  until_episode: z.number().int().nullable(),
  /** The faction that decides where the person is placed; at most one per person. */
  main: z.boolean(),
  dm_only: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Membership = z.infer<typeof membershipSchema>
export type MembershipDraft = Pick<
  Membership,
  'person_id' | 'faction_id' | 'from_episode' | 'until_episode' | 'main' | 'dm_only'
>

export const chronicleSchema = z.object({
  dm: z.boolean(),
  revision: z.number().int(),
  episodes: z.array(episodeSchema),
  people: z.array(personSchema),
  memberships: z.array(membershipSchema).default([]),
  /** RYT-258: the places and first steps; null in an answer from before the cover. */
  shelf: shelfSchema.nullable().default(null),
})
export type Chronicle = z.infer<typeof chronicleSchema>

const snapshotSchema = z.record(z.string(), z.unknown())
export const revisionSchema = z.object({
  id: z.number().int(),
  kind: z.enum(['episode', 'person', 'fact', 'note']),
  element_id: z.uuid(),
  action: z.enum(['create', 'update', 'archive', 'unarchive', 'delete', 'restore']),
  snapshot: snapshotSchema,
  author: authorSchema,
  at: z.string(),
  dm_only: z.boolean().default(false),
})
export type Revision = z.infer<typeof revisionSchema>

/** The history a Player would read: what the DM previews through the Player view. */
export function playerHistory(revisions: Revision[]): Revision[] {
  return revisions.filter((revision) => !revision.dm_only && revision.kind !== 'note')
}

export const limits = {
  name: 80,
  role: 120,
  description: 600,
  faction: 60,
  place: 60,
  playedBy: 60,
  alias: 60,
}
export const maxAliases = 8
export const factLimit = 280
export const noteLimit = 4000

export type PersonDraft = Pick<
  Person,
  | 'name'
  | 'kind'
  | 'aliases'
  | 'role'
  | 'description'
  | 'faction'
  | 'place'
  | 'played_by'
  | 'shape'
  | 'size'
  | 'first_episode'
  | 'dm_only'
>
export type FactDraft = Pick<
  Fact,
  | 'person_id'
  | 'kind'
  | 'status'
  | 'body'
  | 'certainty'
  | 'from_episode'
  | 'until_episode'
  | 'dm_only'
>

export type EpisodeDraft = Pick<Episode, 'number' | 'title' | 'played_on'>
export const episodeLimits = { title: 120 }

/** A place or a faction: the two ways the cast is grouped. */
export type GroupField = 'place' | 'faction'

/**
 * Every place (or faction) in use with how many people have it, most used first (P1 A). Names that
 * differ only in case or accents are one group (M8), shown in their most used spelling and listing
 * every spelling the server stores.
 */
export function groupNames(people: readonly Person[], field: GroupField) {
  const groups = new Map<string, { spellings: Map<string, number>; count: number }>()
  for (const person of people) {
    const name = person[field].trim()
    if (!name) continue
    const group = groups.get(fold(name)) ?? { spellings: new Map<string, number>(), count: 0 }
    group.spellings.set(name, (group.spellings.get(name) ?? 0) + 1)
    group.count += 1
    groups.set(fold(name), group)
  }
  return [...groups.values()]
    .map(({ spellings, count }) => {
      const ordered = [...spellings.entries()].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      )
      return { name: ordered[0]![0], count, spellings: ordered.map(([name]) => name) }
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** A typed place or faction snapped to the spelling already in use, if one matches (M8). */
export function snapGroup(typed: string, names: readonly { name: string }[]) {
  const value = typed.trim()
  return names.find((entry) => fold(entry.name) === fold(value))?.name ?? value
}

/**
 * Whether the cast still names an episode (a fact or a first appearance), so it cannot be removed
 * (E1 A). `episodeInUse` adds what the rest of the module names.
 */
export const episodeNamed = (chronicle: Chronicle, number: number) =>
  chronicle.people.some(
    (person) =>
      person.first_episode === number ||
      person.facts.some((fact) => fact.from_episode === number || fact.until_episode === number),
  )

/** What else in the module can name an episode: the Book, the album and the map. */
export type EpisodeUses = {
  chapters: readonly { episode: number | null }[]
  pictures: readonly { episode: number | null; removed_at: string | null }[]
  threads: readonly { from_episode: number; until_episode: number | null }[]
  plots: readonly { from_episode: number; closed_episode: number | null }[]
}

/**
 * Whether anything names an episode, as the server checks before removing it: the cast, a
 * chapter, a picture still in the album, a thread or a plot thread. Sessions are the DM's alone
 * and are left to the server.
 */
export const episodeInUse = (chronicle: Chronicle, uses: EpisodeUses, number: number) =>
  episodeNamed(chronicle, number) ||
  uses.chapters.some((chapter) => chapter.episode === number) ||
  uses.pictures.some((picture) => picture.removed_at === null && picture.episode === number) ||
  uses.threads.some(
    (thread) => thread.from_episode === number || thread.until_episode === number,
  ) ||
  uses.plots.some((plot) => plot.from_episode === number || plot.closed_episode === number)

export const personDraft = (person: Person): PersonDraft => ({
  name: person.name,
  kind: person.kind,
  aliases: person.aliases,
  role: person.role,
  description: person.description,
  faction: person.faction,
  place: person.place,
  played_by: person.played_by,
  shape: person.shape,
  size: person.size,
  first_episode: person.first_episode,
  dm_only: person.dm_only,
})

export const newPerson = (name: string, extra: Partial<PersonDraft> = {}): PersonDraft => ({
  name,
  kind: 'person',
  aliases: [],
  role: '',
  description: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  ...extra,
})

/** Whether a fact holds at an episode: a status until its end (excluded), a milestone from then on. */
export const holdsAt = (fact: Fact, episode: number) =>
  fact.from_episode <= episode && (fact.until_episode === null || episode < fact.until_episode)

/** The status that holds after an episode: the latest-starting one that is still valid. */
export function statusAt(person: Person, episode: number): Fact | null {
  let best: Fact | null = null
  for (const fact of person.facts)
    if (fact.kind === 'status' && holdsAt(fact, episode))
      if (!best || fact.from_episode >= best.from_episode) best = fact
  return best
}

/** The last episode the story has reached: any episode named by a fact or an episode row. */
export function latestEpisode(chronicle: Chronicle) {
  let latest = 1
  for (const episode of chronicle.episodes) latest = Math.max(latest, episode.number)
  for (const person of chronicle.people)
    for (const fact of person.facts) {
      latest = Math.max(latest, fact.from_episode)
      if (fact.until_episode !== null) latest = Math.max(latest, fact.until_episode)
    }
  // RYT-239: joining or leaving a faction is part of the story's time too.
  for (const membership of chronicle.memberships) {
    latest = Math.max(latest, membership.from_episode)
    if (membership.until_episode !== null) latest = Math.max(latest, membership.until_episode)
  }
  return Math.min(latest, 999)
}

export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** A search match: on the name, role, place or faction, or on an alias (which the list then shows). */
export function matchPerson(person: Person, query: string): { alias?: string } | null {
  const needle = fold(query.trim())
  if (!needle) return {}
  if (
    [person.name, person.role, person.place, person.faction].some((text) =>
      fold(text).includes(needle),
    )
  )
    return {}
  const alias = person.aliases.find((name) => fold(name).includes(needle))
  return alias ? { alias } : null
}

export type CastGroup = { key: string; label: string; people: Person[] }

/** People grouped by place or faction, both sorted; people with neither go last, under `none`. */
export function groupCast(people: Person[], by: 'place' | 'faction', none: string): CastGroup[] {
  const groups = new Map<string, Person[]>()
  for (const person of people) {
    const key = person[by].trim()
    groups.set(key, [...(groups.get(key) ?? []), person])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([key, list]) => ({
      key: key || '\u0000none',
      label: key || none,
      people: list.sort((a, b) => a.name.localeCompare(b.name)),
    }))
}

/**
 * What a Player receives, for the DM previewing as a Player: no DM-only rows, no note, and no place
 * that only DM-only things fill. The album and the map are other answers: `held` counts them.
 */
export function playerView(
  chronicle: Chronicle,
  held: { album?: Held; threads?: Held } = {},
): Chronicle {
  const hidden = new Set(chronicle.people.filter((p) => p.dm_only).map((p) => p.id))
  const cast = { all: chronicle.people.length, seen: chronicle.people.length - hidden.size }
  return {
    ...chronicle,
    dm: false,
    shelf: chronicle.shelf && playerShelf(chronicle.shelf, { ...held, cast }),
    // RYT-238: a hidden membership, or one naming a hidden person or faction, stays with the DM.
    memberships: chronicle.memberships.filter(
      (m) => !m.dm_only && !hidden.has(m.person_id) && !hidden.has(m.faction_id),
    ),
    people: chronicle.people
      .filter((person) => !person.dm_only)
      .map((person) => ({
        ...person,
        note: null,
        facts: person.facts.filter((fact) => !fact.dm_only),
      })),
  }
}

// Small words a monogram skips: a leading article, and joining words inside a name.
const article = /^(el|la|los|las|the)$/i
const joining = /^(el|la|los|las|the|de|del|y|e|of|and)$/i

/** The words of a name a monogram reads: without a leading article or joining words. */
function nameWords(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const from = words.length > 1 && article.test(words[0]!) ? 1 : 0
  return words.slice(from).filter((word, i) => i === 0 || !joining.test(word))
}

/** Two letters for a monogram: the first letters of two words, or of the one word. */
export function initials(name: string) {
  const words = nameWords(name).map((word) => Array.from(word))
  const letters =
    words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? ['?']).slice(0, 2).join('')
  return letters.toUpperCase()
}

/**
 * Monograms for a cast, distinct where they can be (round ten, C1 A): when two people would share
 * letters, the second letter becomes the last letter of the name (Maren MN, Mauro MO), then any
 * later letter that is still free. Read from the people a viewer can see, so a hidden person
 * never changes a visible one's letters.
 */
export function monograms(people: readonly Pick<Person, 'id' | 'name'>[]) {
  const out = new Map<string, string>()
  const base = new Map(people.map((person) => [person.id, initials(person.name)]))
  const count = new Map<string, number>()
  for (const letters of base.values()) count.set(letters, (count.get(letters) ?? 0) + 1)
  const taken = new Set([...base.values()].filter((letters) => count.get(letters) === 1))
  for (const person of [...people].sort((a, b) => a.name.localeCompare(b.name))) {
    const letters = base.get(person.id)!
    if (count.get(letters) === 1) {
      out.set(person.id, letters)
      continue
    }
    const chars = Array.from(nameWords(person.name).join('')).filter((char) =>
      /\p{L}|\p{N}/u.test(char),
    )
    const first = letters.slice(0, 1)
    const candidates = [chars.at(-1), ...chars.slice(1)]
      .filter((char): char is string => Boolean(char))
      .map((char) => (first + char).toUpperCase())
    const free = candidates.find((pair) => !taken.has(pair)) ?? letters
    taken.add(free)
    out.set(person.id, free)
  }
  return out
}

/** Faction colour slot (0–5), stable for a faction name; people without a faction use slot 6. */
export function factionSlot(faction: string) {
  const key = fold(faction.trim())
  if (!key) return 6
  let hash = 0
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return hash % 6
}

/** Splits the aliases field: comma separated, trimmed, without repeats, at most eight. */
export function parseAliases(text: string) {
  const seen = new Set<string>()
  const list: string[] = []
  for (const part of text.split(',')) {
    const alias = part.trim().slice(0, limits.alias)
    if (alias && !seen.has(fold(alias))) {
      seen.add(fold(alias))
      list.push(alias)
    }
  }
  return list.slice(0, maxAliases)
}

export type ChronicleErrorCode =
  | 'forbidden'
  | 'stale'
  | 'quota'
  | 'invalid'
  | 'gone'
  | 'taken'
  | 'removed'
  | 'inUse'
  | 'episodeTaken'
  | 'pen'
  | 'factionInUse'
  | 'overlaps'
  | 'unavailable'
export function chronicleError(message: string): ChronicleErrorCode {
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Episode in use/i.test(message)) return 'inUse'
  if (/Episode taken/i.test(message)) return 'episodeTaken'
  if (/Pen taken/i.test(message)) return 'pen'
  if (/Faction in use/i.test(message)) return 'factionInUse'
  if (/Membership overlaps/i.test(message)) return 'overlaps'
  if (/Album taken/i.test(message)) return 'taken'
  if (/^Removed$/.test(message)) return 'removed'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid/i.test(message)) return 'invalid'
  if (/Unavailable|not found/i.test(message)) return 'gone'
  return 'unavailable'
}
