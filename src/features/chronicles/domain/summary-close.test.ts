import { describe, expect, it } from 'vitest'
import type { Chapter } from './book'
import {
  closeEpisode,
  closeStart,
  closeTarget,
  closeVerdict,
  foldable,
  nothingToTell,
  savedAsSent,
} from './summary-close'
import type { SummaryText } from './summary-draft'

const me = '10000000-0000-4000-8000-000000000001'
const bruna = { id: '10000000-0000-4000-8000-000000000002', name: 'Bruna' }
const now = '2026-12-21T01:00:00Z'
const chapter = (over: Partial<Chapter> = {}): Chapter => ({
  id: 'ch3',
  position: 3,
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
  authors: [bruna],
  created_at: '2026-12-20T23:00:00Z',
  updated_at: '2026-12-20T23:00:00Z',
  updated_by: bruna,
  ...over,
})
const text = (over: Partial<SummaryText> = {}): SummaryText => ({
  title: '',
  summary: '',
  cover: null,
  share: null,
  ...over,
})
const hers = text({ title: 'La marea', summary: 'El agua subió.' })

describe('the episode a close proposes', () => {
  const book = (...chapters: Chapter[]) => ({ now, chapters })
  it('is the open session’s, whatever was told tonight', () => {
    expect(
      closeEpisode({ session: { episode: 7 }, book: book(chapter()), episodes: [{ number: 3 }] }),
    ).toBe(7)
  })
  it('is the one told tonight, else the next', () => {
    const ask = (created_at: string) =>
      closeEpisode({
        session: null,
        book: book(chapter({ created_at })),
        episodes: [{ number: 3 }],
      })
    expect(ask('2026-12-20T07:30:00Z')).toBe(3)
    expect(ask('2026-12-20T06:30:00Z')).toBe(4)
  })
  it('is the newest one nobody has told, and the first in a new campaign', () => {
    expect(closeEpisode({ session: null, book: book(chapter()), episodes: [{ number: 5 }] })).toBe(
      5,
    )
    expect(closeEpisode({ session: null, book: book(), episodes: [] })).toBe(1)
  })
})

describe('the chapter it writes in', () => {
  const ask = (chapters: Chapter[], live = true, made = false) =>
    closeTarget({ chapters, episode: 3, live, made })?.id
  it('is, with a session, the episode’s only chapter while nobody wrote its body', () => {
    expect(ask([chapter()])).toBe('ch3')
    expect(ask([chapter({ written: true })])).toBeUndefined()
    expect(ask([chapter(), chapter({ id: 'b' })])).toBeUndefined()
    expect(ask([chapter({ episode: 4 })])).toBeUndefined()
    expect(foldable([chapter({ written: true })], 3)).toBeUndefined()
  })
  it('is never one that another session’s close made', () => {
    expect(ask([chapter()], true, true)).toBeUndefined()
  })
  it('is, without a session, the summary of the episode as the editor writes it', () => {
    expect(ask([chapter({ written: true })], false)).toBe('ch3')
    expect(ask([chapter(), chapter({ id: 'b', position: 9 })], false)).toBe('b')
  })
})

describe('what the box starts with', () => {
  const start = (target: Chapter | undefined, boxed = false) =>
    closeStart({ target, id: 'new', title: 'Sal', boxed, draft: 'Las notas.' })
  it('is the night’s notes for an episode nobody told', () => {
    expect(start(undefined)).toMatchObject({
      base: { id: 'new', revision: null },
      mine: { title: 'Sal', summary: 'Las notas.', share: null },
      told: false,
    })
    // A chapter with a title and no summary keeps its title.
    expect(start(chapter({ summary: ' ' }))).toMatchObject({
      base: { id: 'ch3', revision: 4 },
      mine: { title: 'La marea', summary: 'Las notas.' },
      told: false,
    })
  })
  it('is their text, with who told it, when someone did', () => {
    expect(start(chapter())).toMatchObject({ mine: hers, teller: bruna, told: true })
  })
  it('ticks the share box for a new text, and says the truth of one already told', () => {
    expect(start(undefined, true).mine.share).toBe(true)
    expect(start(chapter({ shared: false }), true).mine.share).toBe(false)
    expect(start(chapter({ shared: true }), true).mine.share).toBe(true)
  })
})

describe('whose text is saved', () => {
  const nothing = text()
  const mine = text({ summary: 'Lo mío.' })
  const ask = (over: Partial<Parameters<typeof closeVerdict>[0]>) =>
    closeVerdict({ base: nothing, mine, target: undefined, held: false, sent: null, ...over })
  it('goes when nobody told it, or nobody changed what it was written over', () => {
    expect(ask({})).toEqual({ to: 'send', text: mine })
    const edited = text({ ...hers, summary: 'Corregido.' })
    expect(ask({ base: hers, mine: edited, target: chapter({ revision: 9 }) })).toEqual({
      to: 'send',
      text: edited,
    })
  })
  it('asks when someone told it meanwhile, or is writing it now', () => {
    expect(ask({ target: chapter() }).to).toBe('clash')
    const edited = text({ ...hers, summary: 'Corregido.' })
    expect(ask({ base: hers, mine: edited, target: chapter(), held: true }).to).toBe('clash')
    expect(ask({ base: hers, mine: edited, target: chapter({ summary: 'Otra cosa.' }) }).to).toBe(
      'clash',
    )
  })
  it('takes what they last said when the DM changed nothing, even while they write', () => {
    const moved = chapter({ summary: 'Otra cosa.' })
    expect(ask({ base: hers, mine: hers, target: moved, held: true })).toMatchObject({
      to: 'send',
      text: { summary: 'Otra cosa.' },
    })
  })
  it('knows its own first try, whose answer was lost', () => {
    const first = chapter({ title: '', summary: 'Lo mío.', updated_by: { id: me, name: null } })
    const again = text({ summary: 'Lo mío, corregido.' })
    expect(ask({ mine: again, target: first }).to).toBe('clash')
    expect(ask({ mine: again, target: first, sent: { me, text: mine } }).to).toBe('send')
  })
})

describe('after the close', () => {
  it('writes nothing for an empty box, or for their text as it was', () => {
    expect(nothingToTell(text({ title: 'Sal', share: true }), undefined)).toBe(true)
    expect(nothingToTell(text({ summary: 'Algo.' }), undefined)).toBe(false)
    expect(nothingToTell(hers, chapter())).toBe(true)
    expect(nothingToTell({ ...hers, title: 'Otro' }, chapter())).toBe(false)
    expect(nothingToTell({ ...hers, share: true }, chapter({ shared: false }))).toBe(false)
  })
  it('tells a retry’s first text from the one sent', () => {
    const sent = text({ title: 'La marea', summary: 'El agua subió.\n' })
    expect(savedAsSent(sent, chapter())).toBe(true)
    expect(savedAsSent({ ...sent, summary: 'Más.' }, chapter())).toBe(false)
    expect(savedAsSent({ ...sent, title: 'Otro' }, chapter())).toBe(false)
    // What the server keeps for an empty field is theirs, not a lost text.
    expect(savedAsSent(text(), chapter())).toBe(true)
  })
})
