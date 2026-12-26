import { describe, expect, it } from 'vitest'
import {
  bookCode,
  bookEntries,
  chapterWord,
  compareDocs,
  diffWords,
  draftOf,
  draftToRestore,
  entryId,
  moveEntry,
  nextEpisode,
  penState,
  penWait,
  type BookDoc,
  type Chapter,
  type ChapterPage,
  type Part,
} from './book'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const me = id()
const other = id()
const at = '2026-12-04T10:00:00.000Z'

const chapter = (over: Partial<Chapter> = {}): Chapter => ({
  id: id(),
  position: 1,
  episode: null,
  title: '',
  summary: '',
  cover: null,
  written: true,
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
const part = (over: Partial<Part> = {}): Part => ({
  id: id(),
  title: 'Parte',
  position: 1,
  revision: 1,
  updated_at: at,
  ...over,
})
const doc = (...texts: [string, string][]): BookDoc => ({
  type: 'doc',
  content: texts.map(([key, text]) => ({
    type: 'paragraph',
    attrs: { id: key },
    content: text ? [{ type: 'text', text }] : null,
  })),
})
const page = (over: Partial<ChapterPage> = {}): ChapterPage => ({
  ...chapter(),
  now: at,
  body: doc(['abcdef1', 'Hola']),
  pictures: [],
  notes: [],
  dm_notes: [],
  ...over,
})

describe('book index', () => {
  it('numbers chapters across parts and keeps each chapter in the part before it', () => {
    const p = part({ position: 2 })
    const a = chapter({ position: 1 })
    const b = chapter({ position: 3 })
    const c = chapter({ position: 4 })
    const entries = bookEntries({ parts: [p], chapters: [c, a, b] })
    expect(entries.map(entryId)).toEqual([a.id, p.id, b.id, c.id])
    expect(entries.flatMap((e) => (e.kind === 'chapter' ? [[e.number, e.partId]] : []))).toEqual([
      [1, null],
      [2, p.id],
      [3, p.id],
    ])
  })

  it('moves an entry before the one at an index, up or down', () => {
    const [a, b, c] = [chapter({ position: 1 }), chapter({ position: 2 }), chapter({ position: 3 })]
    const entries = bookEntries({ parts: [], chapters: [a!, b!, c!] })
    expect(moveEntry(entries, c!.id, 0)).toEqual([c!.id, a!.id, b!.id])
    expect(moveEntry(entries, a!.id, 3)).toEqual([b!.id, c!.id, a!.id])
    expect(moveEntry(entries, a!.id, 2)).toEqual([b!.id, a!.id, c!.id])
    expect(moveEntry(entries, 'missing', 0)).toEqual([a!.id, b!.id, c!.id])
  })

  it('takes the next episode from the book and the chronicle', () => {
    expect(nextEpisode({ chapters: [] }, [])).toBe(1)
    expect(nextEpisode({ chapters: [chapter({ episode: 4 })] }, [{ number: 6 }])).toBe(7)
  })
})

describe('chapter numbers in words', () => {
  it('prints Spanish ordinals and English numbers', () => {
    expect(chapterWord(7, 'es')).toBe('séptimo')
    expect(chapterWord(12, 'es')).toBe('duodécimo')
    expect(chapterWord(21, 'es')).toBe('vigésimo primero')
    expect(chapterWord(7, 'en')).toBe('seven')
    expect(chapterWord(42, 'en')).toBe('forty-two')
    expect(chapterWord(120, 'en')).toBe('120')
  })
})

describe('the pen', () => {
  const now = Date.parse(at)
  it('tells who holds it and when it goes idle', () => {
    expect(penState(chapter(), me, now, 0).holder).toBe('none')
    const held = chapter({ writer: { id: other, name: 'Ana' }, writer_seen_at: at })
    expect(penState(held, me, now, 0)).toMatchObject({ holder: 'other', idle: false })
    expect(penState(held, me, now + penWait, 0).idle).toBe(true)
    // The server's clock leads by a minute: idle comes a minute sooner on this device.
    expect(penState(held, me, now + penWait - 60_000, 60_000).idle).toBe(true)
  })

  it('counts down after asking, and tells the holder who asked', () => {
    const asked = chapter({
      writer: { id: other, name: 'Ana' },
      writer_seen_at: at,
      request: { by: { id: me, name: 'Yo' }, at },
    })
    expect(penState(asked, me, Date.parse(at) + 30_000, 0)).toMatchObject({
      asked: true,
      takeIn: penWait - 30_000,
    })
    expect(penState(asked, me, Date.parse(at) + penWait + 1, 0).takeIn).toBe(0)
    expect(penState(asked, other, Date.parse(at), 0).askedBy?.id).toBe(me)
  })
})

describe('versions', () => {
  it('marks words added and removed', () => {
    expect(diffWords('el gato negro', 'el perro negro')).toEqual([
      { kind: 'same', text: 'el ' },
      { kind: 'del', text: 'gato' },
      { kind: 'ins', text: 'perro' },
      { kind: 'same', text: ' negro' },
    ])
  })

  it('matches blocks by id, so a moved paragraph is not rewritten', () => {
    const older = doc(['aaaaaa1', 'Uno'], ['bbbbbb2', 'Dos'], ['cccccc3', 'Tres'])
    const current = doc(['bbbbbb2', 'Dos'], ['aaaaaa1', 'Uno más'], ['dddddd4', 'Cuatro'])
    const blocks = compareDocs(older, current, () => '')
    expect(blocks.map((b) => [b.key, b.change])).toEqual([
      ['bbbbbb2', 'same'],
      ['aaaaaa1', 'edit'],
      ['dddddd4', 'ins'],
      ['cccccc3', 'del'],
    ])
  })

  it('reads mentions by the name they have now', () => {
    const person = id()
    const older: BookDoc = { type: 'doc', content: [] }
    const current: BookDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'eeeeee5' },
          content: [{ type: 'mention', attrs: { id: person } }],
        },
      ],
    }
    expect(compareDocs(older, current, (x) => (x === person ? 'Vela' : '?'))[0]?.text).toBe('Vela')
  })
})

describe('local drafts', () => {
  it('offers back only a different copy that is not older than a newer save of its own', () => {
    const shown = page({ revision: 3 })
    const same = { ...draftOf(shown), revision: 3, at: 1 }
    expect(draftToRestore(null, shown)).toBeNull()
    expect(draftToRestore(same, shown)).toBeNull()
    const typed = { ...same, title: 'Nuevo' }
    expect(draftToRestore(typed, shown)).toEqual(typed)
    expect(draftToRestore({ ...typed, revision: 4 }, shown)).toBeNull()
  })
  it('keeps a title the server changed after the draft was taken', () => {
    const renamed = page({ revision: 5, title: 'El nuevo nombre' })
    const old = { ...draftOf(renamed), title: 'Viejo', revision: 4, at: 1 }
    expect(draftToRestore(old, renamed)).toBeNull()
    const typed = { ...old, summary: 'Escrito sin conexión' }
    expect(draftToRestore(typed, renamed)).toEqual({ ...typed, title: 'El nuevo nombre' })
  })
})

describe('errors', () => {
  it('maps server messages and thrown codes', () => {
    expect(bookCode(new Error('Pen taken'))).toBe('pen')
    expect(bookCode(new Error('stale'))).toBe('stale')
    expect(bookCode(new Error('Quota exceeded'))).toBe('quota')
    expect(bookCode('nope')).toBe('unavailable')
  })
})
