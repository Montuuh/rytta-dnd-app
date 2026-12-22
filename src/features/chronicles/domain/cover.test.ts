import { describe, expect, it } from 'vitest'
import { bookSchema, chapterSchema, playerBook, type Book, type Chapter, type Part } from './book'
import type { Episode } from './chronicle'
import {
  bookCounts,
  coverPage,
  coverRecap,
  dropCap,
  lastOutside,
  coverView,
  episodeView,
  firstSteps,
  foldThread,
  lastSummarySchema,
  lastTold,
  threadLength,
  tickedSince,
  type CoverPage,
  type CoverPart,
  type LastSummary,
} from './cover'
import { lastToldCases } from './cover.fixture'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const at = '2026-12-04T10:00:00.000Z'
const chapter = (
  episode: number | null,
  position: number,
  over: Partial<Chapter> = {},
): Chapter => ({
  id: id(),
  position,
  episode,
  title: `T${episode ?? '⁂'}`,
  summary: `S${episode ?? '⁂'}`,
  cover: null,
  written: false,
  shared: null,
  revision: 1,
  writer: null,
  writer_since: null,
  writer_seen_at: null,
  request: null,
  authors: [],
  created_at: at,
  updated_at: at,
  updated_by: null,
  ...over,
})
const part = (title: string, position: number): Part => ({
  id: id(),
  title,
  position,
  revision: 1,
  updated_at: at,
})
const row = (number: number, title = '') => ({ number, title, played_on: `2026-12-${10 + number}` })

/** The thread as text: "Part: 8 7 (6)"; an untold episode is in brackets, the old recap is "R". */
const read = (parts: CoverPart[]) =>
  parts.map(
    ({ title, entries }) =>
      `${title ?? '-'}: ${entries
        .map((e) => (e.kind === 'recap' ? 'R' : e.kind === 'untold' ? `(${e.episode})` : e.title))
        .join(' ')}`,
  )
const lastTitle = ({ last }: CoverPage) =>
  last?.kind === 'chapter' ? last.title : (last?.text ?? null)

describe('"La última vez" (RYT-258)', () => {
  it.each(lastToldCases)('reads $name', ({ chapters, told }) => {
    expect(lastTold(chapters)).toBe(told === null ? null : chapters[told])
    // The order the server sends them in does not matter.
    expect(lastTold(chapters.toReversed())).toBe(told === null ? null : chapters[told])
  })
  it('reads the answer other screens ask for, with and without Crónicas', () => {
    expect(lastSummarySchema.parse(null)).toBeNull()
    const outside = {
      source: 'episode',
      episode: 3,
      title: 'La marea',
      summary: 'Al río',
      played_on: null,
      at,
      author: { id: id(), name: 'Sael' },
    }
    const parsed = lastSummarySchema.parse(outside)
    expect(parsed).toEqual({ ...outside, chapter_id: null, cover: null, recap: null })
    expect(coverRecap(parsed)).toBeNull()
    expect(coverRecap({ ...parsed!, recap: 'Diario' })).toEqual({ text: 'Diario', newest: false })
    expect(coverRecap({ ...parsed!, source: 'recap' })).toEqual({ text: 'Al río', newest: true })
    expect(coverRecap(null)).toBeNull()
    expect(coverRecap(undefined)).toBeNull()
  })
})

describe('the thread of episodes', () => {
  it('goes newest first by the parts of the book, without the last one told', () => {
    const chapters = [1, 2, 3, 4, 5].map((e) => chapter(e, e < 3 ? e : e + 1))
    const page = coverPage(
      { parts: [part('Primera', 0), part('Segunda', 3)], chapters },
      [1, 2, 3, 4, 5].map((e) => row(e)),
      null,
    )
    expect(lastTitle(page)).toBe('T5')
    expect(page.last).toMatchObject({ playedOn: '2026-12-15' })
    expect(page.pending).toBeNull()
    expect(read(page.parts)).toEqual(['Segunda: T4 T3', 'Primera: T2 T1'])
  })
  it('asks for last night above the last told one, and leaves older gaps in their place', () => {
    const chapters = [chapter(1, 1), chapter(3, 2)]
    const page = coverPage(
      { parts: [], chapters },
      [1, 2, 3, 4, 5].map((e) => row(e)),
      null,
    )
    expect(lastTitle(page)).toBe('T3')
    expect(page.pending).toMatchObject({ kind: 'untold', episode: 5 })
    expect(read(page.parts)).toEqual(['-: (4) (2) T1'])
  })
  it('puts a gap in the part of the episode before it', () => {
    const chapters = [chapter(1, 2), chapter(3, 4), chapter(4, 5)]
    const book = { parts: [part('Primera', 1), part('Segunda', 3)], chapters }
    const page = coverPage(book, [row(2)], null)
    expect(read(page.parts)).toEqual(['Segunda: T3', 'Primera: (2) T1'])
  })
  it('keeps two chapters of one episode and a chapter with no episode as knots of their own', () => {
    const chapters = [chapter(1, 1), chapter(1, 2), chapter(null, 3), chapter(2, 4)]
    const page = coverPage({ parts: [], chapters }, [], null)
    expect(read(page.parts)).toEqual(['-: T⁂ T1 T1'])
  })
  it('shows a chapter with no summary in the thread, never as the last time', () => {
    const chapters = [chapter(1, 1), chapter(2, 2, { summary: ' ', written: true })]
    const page = coverPage({ parts: [], chapters }, [], null)
    expect(lastTitle(page)).toBe('T1')
    expect(read(page.parts)).toEqual(['-: T2'])
  })
  it('leaves no chapter out, whatever the order, the gaps and the parts', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let state = seed * 7919
      const pick = (max: number) => (state = (state * 48271) % 2147483647) % max
      const chapters = Array.from({ length: pick(12) }, (_, i) =>
        chapter(pick(5) ? 1 + pick(9) : null, i * 2, { summary: pick(3) ? 'S' : '' }),
      )
      const parts = Array.from({ length: pick(4) }, (_, i) => part(`P${i}`, 1 + 2 * pick(12)))
      const rows = [...new Set(Array.from({ length: pick(12) }, () => 1 + pick(11)))]
      const page = coverPage(
        { parts, chapters },
        rows.map((e) => row(e)),
        pick(2) ? { text: 'R', newest: pick(2) > 0 } : null,
      )
      const entries = [page.last, page.pending, ...page.parts.flatMap((p) => p.entries)]
      const ids = entries.flatMap((e) => (e?.kind === 'chapter' ? [e.id] : []))
      expect(ids.toSorted()).toEqual(chapters.map((c) => c.id).toSorted())
      const told = new Set(chapters.map((c) => c.episode))
      expect(entries.flatMap((e) => (e?.kind === 'untold' ? [e.episode] : [])).toSorted()).toEqual(
        rows.filter((e) => !told.has(e)).toSorted(),
      )
    }
  })
  it('is empty in a new campaign', () => {
    expect(
      coverPage({ parts: [part('P', 1)], chapters: [] }, [], { text: ' ', newest: true }),
    ).toEqual({
      last: null,
      pending: null,
      parts: [],
    })
  })

  const text = `  ${'Una línea larga. '.repeat(110)}\n\nY otra.  `
  const recap = { text, newest: false }
  it('reads the old recap whole until the first summary, then keeps it at the end (T1)', () => {
    const untold = [chapter(1, 1, { summary: '' })]
    const before = coverPage({ parts: [], chapters: untold }, [], recap)
    expect(lastTitle(before)).toBe(text)
    expect(read(before.parts)).toEqual(['-: T1'])
    const book = { parts: [part('Primera', 0)], chapters: [chapter(1, 1), chapter(2, 2)] }
    const after = coverPage(book, [], recap)
    expect(lastTitle(after)).toBe('T2')
    expect(read(after.parts)).toEqual(['Primera: T1', '-: R'])
    expect(after.parts[1]!.entries[0]).toEqual({ kind: 'recap', text })
    // Written from an older app after that episode: it is the newest text, and no episode is lost.
    const newest = coverPage(book, [], { text, newest: true })
    expect(lastTitle(newest)).toBe(text)
    expect(read(newest.parts)).toEqual(['Primera: T2 T1'])
  })
  it('folds a long thread and says how many wait', () => {
    const chapters = Array.from({ length: 100 }, (_, i) => chapter(i + 1, i * 2))
    const { parts } = coverPage({ parts: [part('P', 171)], chapters }, [], null)
    expect(threadLength(parts)).toBe(99)
    const folded = foldThread(parts, 20)
    expect(folded.hidden).toBe(79)
    expect(folded.parts.map((p) => p.entries.length)).toEqual([13, 7])
    expect(foldThread(parts, 200)).toEqual({ parts, hidden: 0 })
  })
  it('drops a picture the album removed', () => {
    const cover = { id: id(), removed_at: at } as Chapter['cover']
    const page = coverPage({ parts: [], chapters: [chapter(1, 1, { cover })] }, [], null)
    expect(page.last).toMatchObject({ kind: 'chapter', cover: null })
  })
})

describe('the first steps (H2)', () => {
  const sael = { by: { id: id(), name: 'Sael' }, at }
  const open = { told: null, met: null, photo: null }
  it('ticks each one with who did it and fills the first open one', () => {
    expect(firstSteps({ ...open, met: sael }, 0)).toEqual([
      { name: 'told', state: 'next', by: null, at: null },
      { name: 'met', state: 'done', ...sael },
      { name: 'photo', state: 'todo', by: null, at: null },
    ])
  })
  it('leaves when the three are done, and with the second episode told (T5)', () => {
    expect(firstSteps({ told: sael, met: sael, photo: sael }, 1)).toBeNull()
    expect(firstSteps({ ...open, told: sael }, 1)).toHaveLength(3)
    expect(firstSteps({ ...open, told: sael }, 2)).toBeNull()
    expect(firstSteps(null, 0)).toBeNull()
  })
  it('ticks the summary just saved before the shelf reloads', () => {
    expect(firstSteps(open, 1)!.map((s) => s.state)).toEqual(['done', 'next', 'todo'])
  })
  it('counts episodes told once each, by a summary or a body', () => {
    const chapters = [
      chapter(1, 1, { written: true }),
      chapter(1, 2),
      chapter(2, 3, { summary: '' }),
      chapter(3, 4, { summary: '', written: true }),
      chapter(null, 5),
    ]
    expect(bookCounts({ chapters })).toEqual({ told: 3, written: 2 })
  })
})

describe('an older answer', () => {
  it('still parses, and sends every chapter to the Libro', () => {
    const { written: _w, shared: _s, ...old } = chapter(1, 1)
    expect(chapterSchema.parse(old)).toMatchObject({ written: true, shared: null })
    const book = { dm: false, now: at, order_revision: 1, parts: [], chapters: [old] }
    expect(bookSchema.parse(book).chapters[0]!.written).toBe(true)
  })
})

describe('what the cover draws', () => {
  const book = (chapters: Chapter[], parts: Part[] = []): Book => ({
    dm: false,
    now: at,
    order_revision: 1,
    parts,
    chapters,
  })
  const episode = (number: number): Episode => ({ ...row(number), id: id(), revision: 1 })
  const base = { last: null, episodes: [], steps: null, places: 0, unfolded: false }
  const open = { told: null, met: null, photo: null }
  const ready = (input: Partial<Parameters<typeof coverView>[0]>) => {
    const view = coverView({ ...base, book: book([]), ...input })
    if (view.kind !== 'ready') throw new Error(view.kind)
    return view
  }
  it('waits for both answers, fails only with the book', () => {
    expect(coverView({ ...base, book: 'loading' }).kind).toBe('loading')
    expect(coverView({ ...base, book: book([]), last: 'loading' }).kind).toBe('loading')
    expect(coverView({ ...base, book: 'error', last: 'loading' }).kind).toBe('error')
    expect(ready({ book: book([chapter(1, 1)]), last: 'error' }).last).toMatchObject({ episode: 1 })
  })
  it('starts a new campaign with its steps alone', () => {
    const steps = firstSteps(open, 0)
    const view = ready({ steps, episodes: [episode(1)] })
    // The open session's episode is the one the first step tells: it is not asked for twice.
    expect(view).toMatchObject({ last: null, pending: null, parts: [], tell: 1, add: false })
    expect(view.lead).toBe('told')
    // Its painting is taller while it is all there is.
    expect(view.tall).toBe(true)
    expect(ready({ steps, places: 2 }).tall).toBe(false)
    expect(ready({}).tall).toBe(false)
    const told = firstSteps({ ...open, told: { by: null, at: null } }, 1)
    expect(ready({ book: book([chapter(1, 1)]), steps: told })).toMatchObject({
      lead: null,
      add: true,
      tell: 2,
    })
  })
  it('asks for an episode when an older campaign has told nothing', () => {
    expect(ready({}).pending).toMatchObject({ kind: 'untold', episode: 1 })
    expect(ready({ episodes: [episode(4)] }).pending).toMatchObject({ episode: 4 })
  })
  // Newest first, without the last one told: S a summary, t a title alone.
  it.each([
    { name: 'two chapters', summaries: 'SS', thread: 'S' },
    { name: 'five, the most that show every summary', summaries: 'SSSSS', thread: 'SSSS' },
    { name: 'five, one told by its title alone', summaries: 'SS-SS', thread: 'StSS' },
    { name: 'six, the first that keep the three latest', summaries: 'SSSSSS', thread: 'SSStt' },
    { name: 'nine, in two parts', summaries: 'SSSSSSSSS', thread: 'SSSttttt', part: 5 },
    {
      name: 'a recent title, not made up for by an older one',
      summaries: 'SSSSSS-SS',
      thread: 'StSttttt',
    },
    { name: 'no older summaries', summaries: '--------S', thread: 'tttttttt' },
    { name: 'a hundred', summaries: 'S'.repeat(100), thread: `SSS${'t'.repeat(96)}` },
  ])('draws summaries for $name', ({ summaries, thread, part: at }) => {
    const chapters = [...summaries].map((mark, i) =>
      chapter(i + 1, i * 2, { summary: mark === 'S' ? 'Told.' : '' }),
    )
    const parts = at === undefined ? [] : [part('One', -1), part('Two', at * 2 - 1)]
    const view = ready({ book: book(chapters, parts), unfolded: true })
    const drawn = view.parts.flatMap(({ entries }) =>
      entries.map((e) => (e.kind === 'chapter' && view.detailed.has(e.id) ? 'S' : 't')),
    )
    expect(drawn.join('')).toBe(thread)
  })
  it('does not count gaps, nor change when the thread unfolds', () => {
    const many = (count: number) => book(Array.from({ length: count }, (_, i) => chapter(i + 1, i)))
    const gaps = [
      chapter(1, 1),
      chapter(2, 2),
      chapter(3, 3),
      chapter(5, 4),
      chapter(6, 5),
      chapter(8, 6),
    ]
    const view = ready({ book: book(gaps), episodes: [episode(4), episode(7)] })
    expect([...view.detailed]).toEqual([gaps[4]!.id, gaps[3]!.id, gaps[2]!.id])
    const hundred = many(100)
    const folded = ready({ book: hundred })
    const all = ready({ book: hundred, unfolded: true })
    expect([folded.hidden, all.hidden, threadLength(all.parts)]).toEqual([79, 0, 99])
    expect(all.detailed).toEqual(folded.detailed)
  })
  it('signs with everyone who wrote, once each', () => {
    const [a, b] = [
      { id: id(), name: 'Ana' },
      { id: id(), name: null },
    ]
    const chapters = [chapter(1, 1, { authors: [a, b] }), chapter(2, 2, { authors: [null, a] })]
    expect(ready({ book: book(chapters) }).authors).toEqual([a, b])
  })
  it('says which steps were ticked, the last one too', () => {
    const before = firstSteps(open, 0)
    const after = firstSteps({ ...open, met: { by: null, at: null } }, 0)
    expect(tickedSince(before, after)).toEqual(['met'])
    expect(tickedSince(after, null)).toEqual(['told', 'photo'])
    expect(tickedSince(after, after)).toEqual([])
    expect(tickedSince(null, before)).toEqual([])
  })
  it('finds one episode by its chapter, with who began it and who touched it up', () => {
    const [a, b] = [
      { id: id(), name: 'Ana' },
      { id: id(), name: 'Blas' },
    ]
    const one = chapter(3, 1, { authors: [a, b] })
    expect(episodeView(book([one]), [episode(3)], one.id)).toMatchObject({
      kind: 'ready',
      told: true,
      touched: [b],
      entry: { id: one.id, playedOn: '2026-12-13' },
    })
    expect(episodeView(book([one]), [], id()).kind).toBe('missing')
    expect(episodeView('error', [], one.id).kind).toBe('error')
  })
  it('hides a DM-only picture from the DM previewing as a Player', () => {
    const cover = { id: id(), dm_only: true } as Chapter['cover']
    expect(playerBook(book([chapter(1, 1, { cover })])).chapters[0]!.cover).toBeNull()
  })
})

describe('what a Player without Crónicas reads, as the DM looks as one', () => {
  const told = (episode: number, over: Partial<Chapter> = {}): Chapter => ({
    id: `ch${episode}`,
    position: episode,
    episode,
    title: `Título ${episode}`,
    summary: `Resumen ${episode}`,
    cover: null,
    written: false,
    shared: false,
    revision: 1,
    writer: null,
    writer_since: null,
    writer_seen_at: null,
    request: null,
    authors: [{ id: 'u1', name: 'Bruna' }],
    created_at: `2026-12-0${episode}T20:00:00Z`,
    updated_at: `2026-12-0${episode}T20:00:00Z`,
    updated_by: null,
    ...over,
  })
  const episodes = [{ number: 1, played_on: '2026-12-01' }]
  const answer = (over: Partial<NonNullable<LastSummary>> = {}): LastSummary => ({
    source: 'episode',
    episode: 2,
    title: 'Título 2',
    summary: 'Resumen 2',
    played_on: null,
    at: '2026-12-02T20:00:00Z',
    author: null,
    chapter_id: 'ch2',
    cover: null,
    recap: null,
    ...over,
  })
  const recap = (at: string) =>
    answer({ source: 'recap', episode: null, title: '', summary: 'Diario', at })
  it('is nothing while no summary was shared and the journal has no recap', () => {
    expect(lastOutside({ last: answer(), chapters: [told(1), told(2)], episodes })).toBeNull()
    expect(lastOutside({ last: null, chapters: [], episodes })).toBeNull()
  })
  it('is the last shared one, not a later private one, without its id or picture', () => {
    const chapters = [told(1, { shared: true }), told(2)]
    expect(lastOutside({ last: answer({ recap: 'Diario' }), chapters, episodes })).toMatchObject({
      source: 'episode',
      episode: 1,
      summary: 'Resumen 1',
      played_on: '2026-12-01',
      author: { name: 'Bruna' },
      chapter_id: null,
      cover: null,
      recap: null,
    })
  })
  it('is the journal’s recap when nothing is shared, or when it is newer than what is', () => {
    const private_ = [told(1), told(2)]
    const only = lastOutside({ last: answer({ recap: 'Diario' }), chapters: private_, episodes })
    expect(only).toMatchObject({ source: 'recap', summary: 'Diario', chapter_id: null })
    const shared = [told(1, { shared: true }), told(2)]
    const read = (at: string) =>
      lastOutside({ last: recap(at), chapters: shared, episodes })?.source
    expect(read('2026-12-03T00:00:00Z')).toBe('recap')
    // The same chapter on both sides: the server's comparison stands.
    expect(
      lastOutside({
        last: recap('2026-12-01T00:00:00Z'),
        chapters: [told(1, { shared: true })],
        episodes,
      })?.source,
    ).toBe('recap')
  })
})

describe('the capital that opens a summary', () => {
  it('is drawn for a letter, also after ¿, ¡ or «, and for nothing else', () => {
    for (const text of ['La marea', 'Él', '¿Quién?', '¡Corred!', '«Nadie', ' Ñandú'])
      expect(dropCap(text)).toBe(true)
    for (const text of ['12 lobos', '— Vamos', '"Vamos"', '…y luego', '', '🐉'])
      expect(dropCap(text)).toBe(false)
  })
})
