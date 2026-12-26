import { describe, expect, it } from 'vitest'
import { chronicleSchema, playerView, type Person } from './chronicle'
import {
  chronicleShelf,
  places,
  shelfSchema,
  shelfState,
  type BookState,
  type CoverTab,
  type Held,
  type Place,
  type Shelf,
  type ShelfState,
} from './shelf'

const sael = { id: '00000000-0000-4000-8000-000000000001', name: 'Sael' }
const done = { by: sael, at: '2026-12-20T22:00:00Z' }
const open = { told: null, met: null, photo: null }
const all: CoverTab[] = ['cover', 'book', 'threads', 'album', 'cast']
const fresh = (placesOpen: Place[] = [], steps: Shelf['steps'] = open): Shelf => ({
  places: placesOpen,
  existing: false,
  steps,
})
const existing: Shelf = { places: [...places], existing: true, steps: null }
const nothing = { told: 0, written: 0 }

/** The states of the list, one word each: ✓ done, » next, · to do. */
const marks = (steps: ReturnType<typeof chronicleShelf>['steps']) =>
  steps && steps.map((step) => ({ done: '✓', next: '»', todo: '·' })[step.state]).join('')

type Row = {
  name: string
  shelf: ShelfState
  book: BookState
  current?: CoverTab
  episodes?: number
  tabs: CoverTab[]
  steps: string | null
  selector?: boolean
}
const table: Row[] = [
  { name: '1 loading', shelf: 'loading', book: 'loading', tabs: [], steps: null },
  { name: '2 new, nothing', shelf: fresh(), book: nothing, tabs: [], steps: '»··' },
  {
    name: '3 new, one summary',
    shelf: fresh([], { ...open, told: done }),
    book: { told: 1, written: 0 },
    tabs: [],
    steps: '✓»·',
  },
  {
    name: '4 new, one visible person',
    shelf: fresh(['cast'], { ...open, met: done }),
    book: nothing,
    tabs: ['cover', 'cast'],
    steps: '»✓·',
  },
  {
    name: '5 new, only a DM-only person, for the DM',
    shelf: fresh(['cast']),
    book: nothing,
    tabs: ['cover', 'cast'],
    steps: '»··',
  },
  { name: '6 the same, for a Player', shelf: fresh(), book: nothing, tabs: [], steps: '»··' },
  {
    name: '7 new, "+ Una foto" then cancelled',
    shelf: fresh(['album']),
    book: nothing,
    tabs: ['cover', 'album'],
    steps: '»··',
  },
  {
    name: '8 new, an old link to Hilos',
    shelf: fresh(),
    book: nothing,
    current: 'threads',
    tabs: ['cover', 'threads'],
    steps: null,
  },
  {
    name: '9 summaries only, six episodes, cast and album in use',
    shelf: fresh(['cast', 'album'], null),
    book: { told: 6, written: 0 },
    episodes: 6,
    tabs: ['cover', 'album', 'cast'],
    steps: null,
    selector: true,
  },
  {
    name: '10 the first chapter with a body',
    shelf: fresh(['book'], { ...open, told: done }),
    book: { told: 1, written: 1 },
    tabs: ['cover', 'book'],
    steps: '✓»·',
  },
  {
    name: '11 the last picture was purged',
    shelf: fresh(['album'], { ...open, photo: { by: null, at: null } }),
    book: nothing,
    tabs: ['cover', 'album'],
    steps: '»·✓',
  },
  {
    name: '12 a campaign that already had nine episodes, no pictures',
    shelf: existing,
    book: { told: 9, written: 9 },
    episodes: 9,
    tabs: all,
    steps: null,
    selector: true,
  },
  {
    name: '13 it already had one episode and DM-only people, for a Player',
    shelf: { ...existing, places: [] },
    book: { told: 0, written: 0 },
    tabs: all,
    steps: null,
  },
  {
    name: '14 an answer from before the cover',
    shelf: 'missing',
    book: { told: 1, written: 1 },
    episodes: 3,
    tabs: all,
    steps: null,
    selector: true,
  },
  {
    name: '15 the book failed to load',
    shelf: fresh(['cast'], { ...open, met: done }),
    book: 'error',
    episodes: 2,
    tabs: ['cover', 'cast'],
    steps: null,
    selector: true,
  },
]

describe('which places of Crónicas show (RYT-258)', () => {
  it.each(table)('$name', ({ shelf, book, current = 'cover', episodes = 1, ...expected }) => {
    const shown = chronicleShelf({ shelf, book, current, episodes })
    expect(shown.tabs).toEqual(expected.tabs)
    expect(marks(shown.steps)).toBe(expected.steps)
    expect(shown.selector).toBe(expected.selector ?? false)
  })

  const subsets = Array.from({ length: 16 }, (_, bits) => places.filter((_p, i) => bits & (1 << i)))
  const books: BookState[] = ['loading', 'error', nothing, { told: 3, written: 2 }]
  const every = subsets.flatMap((places) =>
    books.flatMap((book) =>
      all.map((current) => ({ shelf: fresh(places), book, current, episodes: 1 })),
    ),
  )
  it('always has the tab of the place on screen, in one order', () => {
    for (const input of every) {
      const { tabs } = chronicleShelf(input)
      if (input.current !== 'cover') expect(tabs).toContain(input.current)
      expect(tabs).toEqual(all.filter((tab) => tabs.includes(tab)))
      expect(tabs.length === 0 || tabs[0] === 'cover').toBe(true)
    }
  })
  it('keeps every recorded place when its content is gone', () => {
    for (const input of every) {
      const { tabs } = chronicleShelf({ ...input, book: nothing })
      for (const place of input.shelf.places) expect(tabs).toContain(place)
    }
  })
  it('gives every place to a campaign that already had a chronicle, whatever else it answers', () => {
    for (const input of every)
      expect(chronicleShelf({ ...input, shelf: { ...input.shelf, existing: true } }).tabs).toEqual(
        all,
      )
  })
  it('shows the Libro as soon as the book has a body, before the shelf reloads', () => {
    const input = { shelf: fresh(), current: 'cover', episodes: 1 } as const
    expect(chronicleShelf({ ...input, book: { told: 1, written: 1 } }).tabs).toEqual([
      'cover',
      'book',
    ])
  })
})

describe('the shelf in the answer', () => {
  const answer = { dm: false, revision: 1, episodes: [], people: [] }
  it('reads an older answer as everything shown', () => {
    const parsed = chronicleSchema.parse(answer)
    expect(shelfState(parsed)).toBe('missing')
    expect(shelfState(undefined)).toBe('loading')
  })
  it('reads places, and steps with or without their author', () => {
    const shelf = { places: ['cast'], existing: false, steps: { told: null, met: done, photo: {} } }
    expect(chronicleSchema.parse({ ...answer, shelf }).shelf).toEqual({
      places: ['cast'],
      existing: false,
      steps: { told: null, met: done, photo: { by: null, at: null } },
    })
    expect(shelfSchema.safeParse({ ...shelf, places: ['attic'] }).success).toBe(false)
  })
})

describe('the DM previewing as a Player', () => {
  const person = (dm_only: boolean, n: number) =>
    ({ id: `p${n}`, dm_only, facts: [] }) as unknown as Person
  const preview = (
    shelf: Shelf,
    people: boolean[],
    held: { album?: Held; threads?: Held } = {},
  ) => {
    const view = playerView(
      {
        ...chronicleSchema.parse({ dm: true, revision: 1, episodes: [], people: [], shelf }),
        people: people.map(person),
      },
      held,
    )
    return chronicleShelf({ shelf: shelfState(view), book: nothing, current: 'cover', episodes: 1 })
  }
  const secret = { all: 2, seen: 0 }
  it('gets no tab and no step from people, pictures or threads only the DM sees', () => {
    const shown = preview(fresh(['threads', 'album', 'cast']), [true, true], {
      album: secret,
      threads: secret,
    })
    expect(shown.tabs).toEqual([])
    expect(marks(shown.steps)).toBe('»··')
  })
  it('keeps what a Player sees, what someone opened and what they once saw', () => {
    const met = fresh(['threads', 'album', 'cast'], { ...open, photo: { by: null, at: null } })
    expect(
      preview(met, [true, false], { album: secret, threads: { all: 0, seen: 0 } }).tabs,
    ).toEqual(['cover', 'threads', 'album', 'cast'])
    expect(preview(existing, [true], { album: secret, threads: secret }).tabs).toEqual(all)
  })
})
