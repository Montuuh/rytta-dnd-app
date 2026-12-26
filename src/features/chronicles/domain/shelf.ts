import { z } from 'zod'
import { firstSteps, type Step } from './cover'

/** RYT-258 (H3, H4): the module grows with the table. What shows is decided here and nowhere else. */

const authorSchema = z.object({ id: z.uuid(), name: z.string().nullable() }).nullable()

/** The places behind the cover, in the order their tabs take. */
export const places = ['book', 'threads', 'album', 'cast'] as const
export type Place = (typeof places)[number]
export type CoverTab = 'cover' | Place

/** Who did a first step and when; both are null once what ticked it is gone. */
const stepDoneSchema = z
  .object({ by: authorSchema.default(null), at: z.string().nullable().default(null) })
  .nullable()
  .default(null)
export type StepDone = z.infer<typeof stepDoneSchema>

export const shelfSchema = z.object({
  /** The places this campaign has opened, plus what this reader can see right now. */
  places: z.array(z.enum(places)),
  /** The campaign had a chronicle before the cover: every place shows. */
  existing: z.boolean(),
  /** Counted on what Players can see, for both roles; null once they leave (`firstSteps`). */
  steps: z
    .object({ told: stepDoneSchema, met: stepDoneSchema, photo: stepDoneSchema })
    .nullable()
    .default(null),
})
export type Shelf = z.infer<typeof shelfSchema>

/** `missing`: an answer from before the cover, which shows everything. */
export type ShelfState = Shelf | 'loading' | 'missing'
/** Told episodes and chapters with a body (`bookCounts`), or why they are not known. */
export type BookState = { told: number; written: number } | 'loading' | 'error'

/** What a place holds: everything the DM reads, and how much of it a Player would see. */
export type Held = { all: number; seen: number }

/**
 * The DM's shelf as a Player would get it (`playerView`). The answer lists what its reader sees, so
 * a place with only DM-only things in it is on the DM's shelf alone. It stays for a Player when it
 * holds something they see, when it is empty (someone opened it), or when its step says that they
 * saw something there once. The steps already count only what Players see.
 */
export function playerShelf(shelf: Shelf, held: Partial<Record<Place, Held>>): Shelf {
  if (shelf.existing) return shelf
  const once: Partial<Record<Place, StepDone>> = {
    cast: shelf.steps?.met ?? null,
    album: shelf.steps?.photo ?? null,
  }
  return {
    ...shelf,
    places: shelf.places.filter((place) => {
      const inside = held[place]
      return !inside || inside.seen > 0 || inside.all === 0 || Boolean(once[place])
    }),
  }
}

/** From the second episode on there are two moments to compare (H8). */
export const hasSelector = (episodes: number) => episodes > 1

/** What `useChronicles` holds as the shelf the rule reads. */
export const shelfState = (chronicle: { shelf: Shelf | null } | undefined): ShelfState =>
  !chronicle ? 'loading' : (chronicle.shelf ?? 'missing')

/**
 * Which tabs, first steps and episode selector show. `current` is the address, so an old link to a
 * place nobody has opened still shows that place's tab; `episodes` is the latest episode the story
 * has reached. `tabs` is empty while the cover is the only place: one place needs no tabs.
 */
export function chronicleShelf({
  shelf,
  book,
  current,
  episodes,
}: {
  shelf: ShelfState
  book: BookState
  current: CoverTab
  episodes: number
}): { tabs: CoverTab[]; steps: Step[] | null; selector: boolean } {
  if (shelf === 'loading') return { tabs: [], steps: null, selector: false }
  const counts = typeof book === 'string' ? null : book
  const everything = shelf === 'missing' || shelf.existing
  const open = places.filter(
    (place) =>
      everything ||
      shelf.places.includes(place) ||
      place === current ||
      // The book's own reload can arrive before the shelf's.
      (place === 'book' && (counts?.written ?? 0) > 0),
  )
  return {
    tabs: open.length ? ['cover', ...open] : [],
    // Without the book nobody knows whether the second episode is told: no list rather than a wrong one.
    steps:
      everything || current !== 'cover' || !counts ? null : firstSteps(shelf.steps, counts.told),
    selector: hasSelector(episodes),
  }
}
