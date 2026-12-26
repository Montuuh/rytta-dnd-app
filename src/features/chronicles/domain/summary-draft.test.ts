import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Picture } from './album'
import type { Chapter } from './book'
import {
  baseOf,
  chapterOfEpisode,
  clearSummaryCopy,
  mayRepeat,
  mineOver,
  openSummary,
  readSummaryCopy,
  sameText,
  textOf,
  writeSummaryCopy,
  type SummaryBase,
  type SummaryText,
} from './summary-draft'

const me = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'
const picture = (n: number): Picture =>
  ({
    id: `73000000-0000-4000-8000-00000000000${n}`,
    episode: 3,
    caption: '',
    alt: '',
    full_path: 'f',
    thumb_path: 't',
    width: 10,
    height: 10,
    bytes: 10,
    dm_only: false,
    removed_at: null,
    created_by: null,
    created_at: '2026-12-20T20:00:00Z',
    updated_at: '2026-12-20T20:00:00Z',
    revision: 1,
    people: [],
    albums: [],
  }) as unknown as Picture
const chapter = (over: Partial<Chapter> = {}): Chapter => ({
  id: '75000000-0000-4000-8000-000000000003',
  position: 1,
  episode: 3,
  title: 'La marea',
  summary: 'El agua subió.',
  cover: null,
  written: false,
  shared: null,
  revision: 4,
  writer: null,
  writer_since: null,
  writer_seen_at: null,
  request: null,
  authors: [],
  created_at: '2026-12-20T20:00:00Z',
  updated_at: '2026-12-20T20:00:00Z',
  updated_by: { id: other, name: 'Bruna' },
  ...over,
})
const text = (over: Partial<SummaryText> = {}): SummaryText => ({
  title: 'La marea',
  summary: 'El agua subió.',
  cover: null,
  share: null,
  ...over,
})
const nothing: SummaryBase = {
  id: '75000000-0000-4000-8000-0000000000aa',
  revision: null,
  text: text({ title: '', summary: '' }),
}

describe('what the box holds', () => {
  it('is the same text with other spaces around it, and not with another picture or share', () => {
    expect(sameText(text(), text({ title: ' La marea ', summary: 'El agua subió.\r\n' }))).toBe(
      true,
    )
    expect(sameText(text(), text({ cover: picture(1) }))).toBe(false)
    expect(sameText(text({ share: true }), text({ share: false }))).toBe(false)
  })
  it('ticks the share box by what the chapter says, and only while it is on screen', () => {
    expect(textOf(chapter({ shared: true }), true).share).toBe(true)
    expect(textOf(chapter({ shared: false }), true).share).toBe(false)
    expect(textOf(chapter({ shared: null }), true).share).toBe(false)
    expect(textOf(chapter({ shared: true }), false).share).toBeNull()
  })
  it('finds the furthest chapter of an episode', () => {
    const list = [chapter({ id: 'a', position: 9 }), chapter({ id: 'b', position: 2 })]
    expect(chapterOfEpisode(list, 3)?.id).toBe('a')
    expect(chapterOfEpisode(list, 4)).toBeUndefined()
    expect(chapterOfEpisode([chapter({ episode: null })], null)).toBeUndefined()
  })
})

describe('writing over someone else', () => {
  it('keeps of theirs what the writer never touched', () => {
    const theirs = text({ title: 'Sal', summary: 'Lo suyo.', cover: picture(1) })
    expect(mineOver(text(), text({ summary: 'Lo mío.' }), theirs)).toEqual({
      ...theirs,
      summary: 'Lo mío.',
    })
    expect(mineOver(text({ cover: picture(1) }), text(), theirs).cover).toBeNull()
  })
  it('goes again alone only when what is written did not change, or is this device’s last try', () => {
    expect(mayRepeat(text(), chapter({ revision: 9 }), null)).toBe(true)
    const moved = chapter({ summary: 'Otra cosa.' })
    expect(mayRepeat(text(), moved, null)).toBe(false)
    const sent = { me, text: text({ summary: 'Otra cosa.' }) }
    expect(mayRepeat(text(), moved, sent)).toBe(false)
    expect(mayRepeat(text(), { ...moved, updated_by: { id: me, name: null } }, sent)).toBe(true)
  })
})

describe('opening with a copy on this device', () => {
  const at = 1_800_000_000_000
  const fresh = baseOf(chapter(), false)
  it('opens on the server’s text without one, or with one that says the same', () => {
    expect(openSummary(fresh, chapter(), null)).toMatchObject({ mine: fresh.text, restored: null })
    expect(openSummary(fresh, chapter(), { ...fresh, mine: text(), at }).restored).toBeNull()
  })
  it('brings the copy back, also when only the chapter’s body moved', () => {
    for (const revision of [4, 2])
      expect(
        openSummary(fresh, chapter(), { ...fresh, revision, mine: text({ title: 'Mío' }), at }),
      ).toMatchObject({ mine: { title: 'Mío' }, restored: at, clash: false, base: { revision: 4 } })
  })
  it('shows both texts when someone saved since', () => {
    const copy = { ...fresh, revision: 2, text: text({ summary: 'Antes.' }), at }
    const opened = openSummary(fresh, chapter(), { ...copy, mine: text({ summary: 'Mío.' }) })
    expect(opened).toMatchObject({ clash: true, base: { revision: 2 }, mine: { summary: 'Mío.' } })
  })
  it('a copy of an untold episode repeats its id, or meets who told it first', () => {
    const copy = { ...nothing, mine: text({ summary: 'Mío.' }), at }
    const again = { ...nothing, id: '75000000-0000-4000-8000-0000000000bb' }
    expect(openSummary(again, undefined, copy)).toMatchObject({
      base: { id: nothing.id, revision: null },
      clash: false,
    })
    expect(openSummary(fresh, chapter(), copy).clash).toBe(true)
    // A chapter the session's close left with neither title nor summary has nothing to lose.
    const blank = chapter({ title: '', summary: '' })
    expect(openSummary(baseOf(blank, false), blank, copy)).toMatchObject({
      clash: false,
      base: { id: blank.id, revision: 4 },
    })
  })
  it('answers for the share box only when the copy had it', () => {
    const boxed = baseOf(chapter({ shared: true }), true)
    const copy = { ...fresh, mine: text({ summary: 'Mío.' }), at }
    expect(openSummary(boxed, chapter(), copy).mine.share).toBe(true)
    const unticked = { ...boxed, mine: text({ share: false }), at }
    expect(openSummary(boxed, chapter(), unticked).mine.share).toBe(false)
    expect(
      openSummary(fresh, chapter(), { ...unticked, mine: text({ title: 'x', share: false }) }).mine
        .share,
    ).toBeNull()
  })
})

describe('the copy on this device', () => {
  afterEach(() => vi.unstubAllGlobals())
  const scope = { userId: 'u1', campaignId: 'c1', chapterId: null, episode: 3 }
  const copy = { ...nothing, mine: text({ cover: null }), at: 1 }
  const storage = () => {
    const map = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    })
    return map
  }
  it('is found again by the episode once it has a chapter, and cleared under both names', () => {
    const map = storage()
    expect(writeSummaryCopy(scope, copy)).toBe(true)
    expect([...map.keys()]).toEqual(['rytta.book.summary.u1.c1.e3'])
    const told = { ...scope, chapterId: 'ch1' }
    expect(readSummaryCopy(told)).toEqual(copy)
    expect(readSummaryCopy({ ...told, userId: 'u2' })).toBeNull()
    writeSummaryCopy(told, copy)
    clearSummaryCopy(told)
    expect(map.size).toBe(0)
  })
  it('is null when damaged, and says when the device keeps nothing', () => {
    const map = storage()
    map.set('rytta.book.summary.u1.c1.e3', '{"id":1}')
    expect(readSummaryCopy(scope)).toBeNull()
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('full')
      },
    })
    expect(writeSummaryCopy(scope, copy)).toBe(false)
    // Not kept, but still here while the app is open.
    expect(readSummaryCopy(scope)).toEqual(copy)
    clearSummaryCopy(scope)
    expect(readSummaryCopy(scope)).toBeNull()
  })
})
