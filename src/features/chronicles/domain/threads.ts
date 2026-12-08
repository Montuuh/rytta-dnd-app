import { z } from 'zod'
import { certainties, fold, type Chronicle, type Person } from './chronicle'

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()

export const strokes = ['solid', 'dashed', 'dotted', 'double'] as const
export const arrows = ['none', 'end', 'both'] as const
export const kindIcons = [
  'heart',
  'swords',
  'shield',
  'crown',
  'skull',
  'eye',
  'scroll',
  'link',
  'handshake',
  'flame',
  'star',
  'key',
] as const
export const stickyColours = ['yellow', 'pink', 'blue', 'green'] as const
export type Stroke = (typeof strokes)[number]
export type Arrow = (typeof arrows)[number]
export type KindIcon = (typeof kindIcons)[number]
export type StickyColour = (typeof stickyColours)[number]

/** Colours the kind and zone editors offer; any #rrggbb is valid in the database. */
export const palette = [
  '#9fd0a8',
  '#f08aa8',
  '#8fb6f0',
  '#f0705a',
  '#e8c46a',
  '#c3a8ee',
  '#cbb699',
  '#7fd1cf',
  '#d9a3d8',
] as const

const pictureRefSchema = z
  .object({
    id: z.uuid(),
    thumb_path: z.string(),
    full_path: z.string(),
    caption: z.string(),
    removed: z.boolean(),
  })
  .nullable()
export type PictureRef = z.infer<typeof pictureRefSchema>

export const kindSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  colour: z.string().regex(/^#[0-9a-f]{6}$/),
  stroke: z.enum(strokes),
  width: z.number().int().min(1).max(3),
  arrow: z.enum(arrows),
  icon: z.enum(kindIcons).nullable(),
  position: z.number().int(),
  /** D3 A: a DM-only kind hides its threads from Players. */
  dm_only: z.boolean().default(false),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type ThreadKind = z.infer<typeof kindSchema>

export const threadSchema = z.object({
  id: z.uuid(),
  from_person: z.uuid(),
  to_person: z.uuid(),
  kind_id: z.uuid(),
  motive: z.string(),
  certainty: z.enum(certainties),
  from_episode: z.number().int(),
  until_episode: z.number().int().nullable(),
  picture: pictureRefSchema,
  dm_only: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Thread = z.infer<typeof threadSchema>

export const stickySchema = z.object({
  id: z.uuid(),
  person_id: z.uuid().nullable(),
  thread_id: z.uuid().nullable(),
  x: z.number(),
  y: z.number(),
  colour: z.enum(stickyColours),
  body: z.string(),
  picture: pictureRefSchema,
  folded: z.boolean(),
  dm_only: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Sticky = z.infer<typeof stickySchema>

export const zoneSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  colour: z.string().regex(/^#[0-9a-f]{6}$/),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  /** D3 A: a DM-only zone is not drawn for Players. */
  dm_only: z.boolean().default(false),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Zone = z.infer<typeof zoneSchema>

export const plotSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  people: z.array(z.uuid()),
  from_episode: z.number().int(),
  closed_episode: z.number().int().nullable(),
  x: z.number(),
  y: z.number(),
  dm_only: z.boolean(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Plot = z.infer<typeof plotSchema>

export const positionSchema = z.object({
  person_id: z.uuid(),
  x: z.number(),
  y: z.number(),
  revision: z.number().int(),
  updated_at: z.string(),
  updated_by: authorSchema,
})
export type Position = z.infer<typeof positionSchema>

export const threadMapSchema = z.object({
  dm: z.boolean(),
  revision: z.number().int(),
  kinds: z.array(kindSchema),
  threads: z.array(threadSchema),
  stickies: z.array(stickySchema),
  zones: z.array(zoneSchema),
  plots: z.array(plotSchema),
  positions: z.array(positionSchema),
})
export type ThreadMap = z.infer<typeof threadMapSchema>

/** The answer of a move: each person's new position, or `removed` when sent back to the row. */
export const movedSchema = z.array(
  z.union([positionSchema, z.object({ person_id: z.uuid(), removed: z.literal(true) })]),
)

export const threadLimits = { kindName: 40, motive: 140, sticky: 280, zoneName: 60, plot: 200 }
/** The answer of an arrangement or its undo: its id and every element it touched that the caller sees. */
export const arrangedSchema = z.object({
  /** Null when nothing moved: there is nothing to undo. */
  arrangement: z.uuid().nullable(),
  /** A person an undo took back off the map arrives as `removed`, as in a move. */
  people: movedSchema.default([]),
  zones: z.array(zoneSchema).default([]),
  plots: z.array(plotSchema).default([]),
  stickies: z.array(stickySchema).default([]),
})
export type Arranged = z.infer<typeof arrangedSchema>

export const maxPlotPeople = 12

export type KindDraft = Pick<
  ThreadKind,
  'name' | 'colour' | 'stroke' | 'width' | 'arrow' | 'icon' | 'position'
>
export type ThreadDraft = Pick<
  Thread,
  | 'from_person'
  | 'to_person'
  | 'kind_id'
  | 'motive'
  | 'certainty'
  | 'from_episode'
  | 'until_episode'
  | 'dm_only'
> & { picture_id: string | null }
export type StickyDraft = Pick<
  Sticky,
  'person_id' | 'thread_id' | 'x' | 'y' | 'colour' | 'body' | 'folded' | 'dm_only'
> & { picture_id: string | null }
export type ZoneDraft = Pick<Zone, 'name' | 'colour' | 'x' | 'y' | 'width' | 'height'>
export type PlotDraft = Pick<
  Plot,
  'body' | 'people' | 'from_episode' | 'closed_episode' | 'x' | 'y' | 'dm_only'
>
/** What an arrangement writes: explicit elements; a zone's `carry` moves what stands inside it. */
export type ArrangePayload = {
  people?: { person_id: string; x: number; y: number; revision: number | null }[]
  zones?: {
    id: string
    x: number
    y: number
    width: number
    height: number
    revision: number
    carry: 'shift' | 'scale' | 'none'
  }[]
  plots?: { id: string; x: number; y: number; revision: number }[]
  stickies?: { id: string; x: number; y: number; revision: number }[]
}
export type MoveItem = { person_id: string; x: number | null; y: number | null }

export const kindDraft = (kind: ThreadKind): KindDraft => ({
  name: kind.name,
  colour: kind.colour,
  stroke: kind.stroke,
  width: kind.width,
  arrow: kind.arrow,
  icon: kind.icon,
  position: kind.position,
})
export const threadDraft = (thread: Thread): ThreadDraft => ({
  from_person: thread.from_person,
  to_person: thread.to_person,
  kind_id: thread.kind_id,
  motive: thread.motive,
  certainty: thread.certainty,
  from_episode: thread.from_episode,
  until_episode: thread.until_episode,
  picture_id: thread.picture?.id ?? null,
  dm_only: thread.dm_only,
})
export const stickyDraft = (sticky: Sticky): StickyDraft => ({
  person_id: sticky.person_id,
  thread_id: sticky.thread_id,
  x: sticky.x,
  y: sticky.y,
  colour: sticky.colour,
  body: sticky.body,
  picture_id: sticky.picture?.id ?? null,
  folded: sticky.folded,
  dm_only: sticky.dm_only,
})
export const zoneDraft = (zone: Zone): ZoneDraft => ({
  name: zone.name,
  colour: zone.colour,
  x: zone.x,
  y: zone.y,
  width: zone.width,
  height: zone.height,
})
export const plotDraft = (plot: Plot): PlotDraft => ({
  body: plot.body,
  people: plot.people,
  from_episode: plot.from_episode,
  closed_episode: plot.closed_episode,
  x: plot.x,
  y: plot.y,
  dm_only: plot.dm_only,
})

/** Where a thread stands after an episode: drawn, ended (grey, no text) or not begun (hidden). */
export type ThreadMoment = 'active' | 'ended' | 'later'
export function threadMoment(
  thread: Pick<Thread, 'from_episode' | 'until_episode'>,
  episode: number,
) {
  if (thread.from_episode > episode) return 'later' as const
  if (thread.until_episode !== null && episode >= thread.until_episode) return 'ended' as const
  return 'active' as const
}

/** The other end of a thread, seen from one person. */
export const otherEnd = (thread: Thread, personId: string) =>
  thread.from_person === personId ? thread.to_person : thread.from_person

/** The threads of one person, the ones drawn now first, then by episode. */
export function threadsOf(map: ThreadMap, personId: string, episode: number) {
  const order = { active: 0, ended: 1, later: 2 }
  return map.threads
    .filter((t) => t.from_person === personId || t.to_person === personId)
    .sort(
      (a, b) =>
        order[threadMoment(a, episode)] - order[threadMoment(b, episode)] ||
        a.from_episode - b.from_episode,
    )
}

/** What a Player receives, for the DM previewing as a Player. */
export function playerMap(map: ThreadMap, chronicle: Chronicle): ThreadMap {
  const hidden = new Set(chronicle.people.filter((p) => p.dm_only).map((p) => p.id))
  // D3 A: a DM-only kind takes its threads with it; a DM-only zone is not drawn.
  const secretKinds = new Set(map.kinds.filter((k) => k.dm_only).map((k) => k.id))
  const threads = map.threads.filter(
    (t) =>
      !t.dm_only &&
      !secretKinds.has(t.kind_id) &&
      !hidden.has(t.from_person) &&
      !hidden.has(t.to_person),
  )
  const shown = new Set(threads.map((t) => t.id))
  return {
    ...map,
    dm: false,
    kinds: map.kinds.filter((k) => !k.dm_only),
    zones: map.zones.filter((z) => !z.dm_only),
    threads,
    stickies: map.stickies.filter(
      (s) =>
        !s.dm_only &&
        !(s.person_id && hidden.has(s.person_id)) &&
        !(s.thread_id && !shown.has(s.thread_id) && map.threads.some((t) => t.id === s.thread_id)),
    ),
    plots: map.plots
      .filter((p) => !p.dm_only)
      .map((p) => ({ ...p, people: p.people.filter((id) => !hidden.has(id)) })),
    positions: map.positions.filter((p) => !hidden.has(p.person_id)),
  }
}

export type Point = { x: number; y: number }

/** Spacing of the map, in map units: a person's slot and the gap between groups. */
export const grid = { column: 190, row: 150, groupGap: 120 }

/** Rounds to the tenth the database keeps, so a saved position reads back unchanged. */
export const tenth = (value: number) => Math.round(value * 10) / 10

/** Whether a point is inside a zone. */
export const inZone = (zone: Pick<Zone, 'x' | 'y' | 'width' | 'height'>, point: Point) =>
  point.x >= zone.x &&
  point.x <= zone.x + zone.width &&
  point.y >= zone.y &&
  point.y <= zone.y + zone.height

/**
 * The zone a point falls in: the smallest that holds it, so a zone drawn inside another wins;
 * equal areas go to the lower id, so the choice is the same wherever it is made.
 */
export function zoneAt<Z extends Pick<Zone, 'x' | 'y' | 'width' | 'height'> & { id?: string }>(
  zones: Z[],
  point: Point,
) {
  let best: Z | null = null
  for (const zone of zones)
    if (inZone(zone, point)) {
      const area = zone.width * zone.height
      const held = best ? best.width * best.height : Infinity
      if (area < held || (area === held && (zone.id ?? '') < (best?.id ?? ''))) best = zone
    }
  return best
}

/**
 * H1 D, far away: the threads between two zones drawn as one line per pair, with how many there
 * are. Threads inside a zone, or with an end outside every zone, are left out.
 */
export function zoneBundles(
  threads: Pick<Thread, 'from_person' | 'to_person'>[],
  zoneOf: (personId: string) => string | null,
) {
  const pairs = new Map<string, { from: string; to: string; count: number }>()
  for (const thread of threads) {
    const a = zoneOf(thread.from_person)
    const b = zoneOf(thread.to_person)
    if (!a || !b || a === b) continue
    const [from, to] = a < b ? [a, b] : [b, a]
    const key = `${from}|${to}`
    const pair = pairs.get(key) ?? { from, to, count: 0 }
    pair.count++
    pairs.set(key, pair)
  }
  return [...pairs.values()]
}

/** The zone a plot belongs to: where most of its people stand, else where its card was left. */
export function plotZone(
  plot: Pick<Plot, 'people' | 'x' | 'y'>,
  zoneOf: (personId: string) => string | null,
  zones: Pick<Zone, 'id' | 'x' | 'y' | 'width' | 'height'>[],
) {
  const counts = new Map<string, number>()
  for (const id of plot.people) {
    const zone = zoneOf(id)
    if (zone) counts.set(zone, (counts.get(zone) ?? 0) + 1)
  }
  let best: string | null = null
  for (const [zone, count] of counts) if (!best || count > counts.get(best)!) best = zone
  return best ?? zoneAt(zones, plot)?.id ?? null
}

/** The plots open at an episode first, newest first; closed ones after them (H2 A). */
export function plotsAt(plots: Plot[], episode: number) {
  const closed = (plot: Plot) => plot.closed_episode !== null && plot.closed_episode <= episode
  return plots
    .filter((plot) => plot.from_episode <= episode)
    .sort(
      (a, b) =>
        Number(closed(a)) - Number(closed(b)) ||
        b.from_episode - a.from_episode ||
        a.body.localeCompare(b.body),
    )
}

/** A search over the map's people: by name or alias, accents ignored. */
export const personMatches = (person: Person, query: string) => {
  const needle = fold(query.trim())
  return (
    !needle ||
    fold(person.name).includes(needle) ||
    person.aliases.some((alias) => fold(alias).includes(needle))
  )
}

/** The latest milestone of a person at an episode, for the pennant on the map. */
export function milestoneAt(person: Person, episode: number) {
  let best: Person['facts'][number] | null = null
  for (const fact of person.facts)
    if (fact.kind === 'milestone' && fact.from_episode <= episode)
      if (!best || fact.from_episode >= best.from_episode) best = fact
  return best
}

/** A free spot near a point: the first slot on a growing ring that no placed person uses. */
export function freeSpotNear(center: Point, taken: Point[], gap = grid.column) {
  const free = (p: Point) =>
    taken.every((t) => Math.abs(t.x - p.x) > gap * 0.6 || Math.abs(t.y - p.y) > gap * 0.5)
  for (let ring = 1; ring < 8; ring++)
    for (let step = 0; step < ring * 8; step++) {
      const angle = (step / (ring * 8)) * Math.PI * 2
      const spot = {
        x: tenth(center.x + Math.cos(angle) * gap * ring),
        y: tenth(center.y + Math.sin(angle) * gap * 0.8 * ring),
      }
      if (free(spot)) return spot
    }
  return { x: tenth(center.x + gap), y: tenth(center.y) }
}

/**
 * A free spot inside a zone: the first slot, reading left to right and top to bottom, that no
 * placed person uses; a zone that is full gets the nearest free spot to its middle.
 */
export function freeSpotIn(
  zone: Pick<Zone, 'x' | 'y' | 'width' | 'height'>,
  taken: Point[],
  gap = grid.column,
) {
  const free = (p: Point) =>
    taken.every((t) => Math.abs(t.x - p.x) > gap * 0.6 || Math.abs(t.y - p.y) > gap * 0.5)
  // Below the zone's name, with room for a mark and its label; a node is 132px wide.
  const top = 48
  const side = 16
  const nodeWidth = 132
  const nodeHeight = 100
  for (let y = zone.y + top; y + nodeHeight <= zone.y + zone.height; y += grid.row * 0.85)
    for (let x = zone.x + side; x + nodeWidth <= zone.x + zone.width; x += gap) {
      const spot = { x: tenth(x), y: tenth(y) }
      if (free(spot)) return spot
    }
  return freeSpotNear(
    { x: zone.x + zone.width / 2 - nodeWidth / 2, y: zone.y + zone.height / 2 },
    taken,
    gap,
  )
}

/**
 * H12: what another member changed between two reads of the map, by element (a person for a
 * move), with their name. The viewer's own writes and unchanged elements are left out.
 */
export function changedByOthers(before: ThreadMap, after: ThreadMap, viewer: string) {
  type Stamped = { updated_at: string; updated_by: { id: string; name: string | null } | null }
  const stamps = new Map<string, string>()
  const index = (id: string, item: Stamped) => stamps.set(id, item.updated_at)
  for (const x of [...before.threads, ...before.stickies, ...before.plots, ...before.zones])
    index(x.id, x)
  for (const x of before.positions) index(x.person_id, x)
  const changed = new Map<string, string>()
  const check = (id: string, item: Stamped) => {
    if (stamps.get(id) !== item.updated_at && item.updated_by && item.updated_by.id !== viewer)
      changed.set(id, item.updated_by.name ?? '…')
  }
  for (const x of [...after.threads, ...after.stickies, ...after.plots, ...after.zones])
    check(x.id, x)
  for (const x of after.positions) check(x.person_id, x)
  return changed
}
