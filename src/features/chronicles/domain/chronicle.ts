import { z } from 'zod'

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

export const personSchema = z.object({
  id: z.uuid(),
  name: z.string(),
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

export const chronicleSchema = z.object({
  dm: z.boolean(),
  revision: z.number().int(),
  episodes: z.array(episodeSchema),
  people: z.array(personSchema),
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

export const personDraft = (person: Person): PersonDraft => ({
  name: person.name,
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

export const newPerson = (name: string): PersonDraft => ({
  name,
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
  return Math.min(latest, 999)
}

export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** A search match: on the name or role, or on an alias (which the list then shows). */
export function matchPerson(person: Person, query: string): { alias?: string } | null {
  const needle = fold(query.trim())
  if (!needle) return {}
  if (fold(person.name).includes(needle) || fold(person.role).includes(needle)) return {}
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

/** What a Player receives, for the DM previewing as a Player: no DM-only rows, no note. */
export function playerView(chronicle: Chronicle): Chronicle {
  return {
    ...chronicle,
    dm: false,
    people: chronicle.people
      .filter((person) => !person.dm_only)
      .map((person) => ({
        ...person,
        note: null,
        facts: person.facts.filter((fact) => !fact.dm_only),
      })),
  }
}

/** Two letters for a monogram, skipping a leading article. */
export function initials(name: string) {
  const words = name
    .trim()
    .replace(/^(el|la|los|las|the)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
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
  'forbidden' | 'stale' | 'quota' | 'invalid' | 'gone' | 'taken' | 'removed' | 'unavailable'
export function chronicleError(message: string): ChronicleErrorCode {
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Album taken/i.test(message)) return 'taken'
  if (/^Removed$/.test(message)) return 'removed'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid/i.test(message)) return 'invalid'
  if (/Unavailable|not found/i.test(message)) return 'gone'
  return 'unavailable'
}
