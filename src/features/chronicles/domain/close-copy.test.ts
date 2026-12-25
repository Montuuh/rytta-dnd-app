import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearCloseCopy,
  closeUnsaved,
  readCloseCopy,
  resumeJournal,
  resumeStep,
  writeCloseCopy,
  type ChapterStepDraft,
  type ChosenDate,
  type CloseCopy,
} from './close-copy'
import type { LiveSession } from './live'
import type { SummaryText } from './summary-draft'

const id = (n: number) => `75000000-0000-4000-8000-00000000000${n}`
const session = (n: number): LiveSession => ({
  id: id(n),
  episode: 3,
  opened_at: '2026-12-21T20:00:00Z',
  opened_by: null,
  closed_at: null,
  closed_by: null,
  chapter_id: null,
})
const text = (over: Partial<SummaryText> = {}): SummaryText => ({
  title: '',
  summary: '',
  cover: null,
  share: null,
  ...over,
})
const typed = {
  base: { id: id(3), revision: 4, text: text({ summary: 'Suyo.' }) },
  text: text({ summary: 'Mío.' }),
}
const step = (over: Partial<ChapterStepDraft> = {}): ChapterStepDraft => ({
  session: session(1),
  chapterId: id(9),
  episode: 3,
  typed,
  skip: [id(5)],
  ...over,
})
const journal = { encounterId: '', pendingReward: '', privateNote: 'Cuervo', nextScene: '' }
const copy = (over: Partial<CloseCopy> = {}): CloseCopy => ({
  at: 1,
  step: 2,
  base: { ...journal, revision: 1 },
  journal,
  journalSaved: false,
  chapter: null,
  ...over,
})

const chosen: ChosenDate = {
  draft: {
    day: '2027-01-14',
    time: '19:00',
    zone: 'Europe/Madrid',
    place: 'Casa de Olga',
    note: '',
  },
  requestId: id(7),
  seen: { id: id(6), revision: 3 },
}

describe('whether the close has something unsaved', () => {
  it('any journal field changed, until the journal is saved', () => {
    expect(closeUnsaved(copy())).toBe(false)
    expect(closeUnsaved(copy({ journal: { ...journal, privateNote: 'Cuervo ' } }))).toBe(false)
    for (const field of ['encounterId', 'pendingReward', 'privateNote', 'nextScene'] as const) {
      const changed = copy({ journal: { ...journal, [field]: 'Otra cosa' } })
      expect(closeUnsaved(changed)).toBe(true)
      expect(closeUnsaved({ ...changed, journalSaved: true })).toBe(false)
    }
  })
  it('a summary the DM typed, also after the journal is saved; the notes’ own draft is not', () => {
    expect(closeUnsaved(copy({ chapter: step({ typed: null }) }))).toBe(false)
    expect(closeUnsaved(copy({ chapter: step(), journalSaved: true }))).toBe(true)
  })
  it('a next date the DM chose, also after the journal is saved (RYT-263)', () => {
    expect(closeUnsaved(copy({ next: null }))).toBe(false)
    expect(closeUnsaved(copy({ next: chosen }))).toBe(true)
    expect(closeUnsaved(copy({ next: chosen, journalSaved: true }))).toBe(true)
  })
})

describe('coming back to the journal’s steps', () => {
  const fresh = { ...journal, privateNote: 'Cambio desde la tableta', revision: 2 }
  it('follow the server when nobody touched them, or without a copy', () => {
    const now = { base: fresh, journal: fresh, journalSaved: false }
    expect(resumeJournal(null, fresh)).toEqual(now)
    expect(resumeJournal(copy({ chapter: step() }), fresh)).toEqual(now)
  })
  it('stay as they were written, over what they were written on, when touched or saved', () => {
    const touched = copy({ journal: { ...journal, privateNote: 'Mío' } })
    expect(resumeJournal(touched, fresh)).toEqual({
      base: touched.base,
      journal: touched.journal,
      journalSaved: false,
    })
    expect(resumeJournal(copy({ journalSaved: true }), fresh)).toMatchObject({
      base: { revision: 1 },
      journalSaved: true,
    })
  })
})

describe('coming back to the last step', () => {
  it('goes on as it was in the same session, or still without one', () => {
    expect(resumeStep(step({ back: true }), session(1), id(8))).toEqual(step())
    const plain = step({ session: null })
    expect(resumeStep({ ...plain, back: true }, null, id(8))).toEqual(plain)
  })
  it('keeps the text and forgets what it was over when the session is another or closed', () => {
    for (const now of [null, session(2)])
      expect(resumeStep(step({ back: true }), now, id(8))).toEqual({
        session: now,
        chapterId: id(8),
        episode: 3,
        skip: [],
        typed: { base: { id: id(8), revision: null, text: text() }, text: typed.text },
      })
  })
})

describe('the copy on this device', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('comes back marked as such, for its own account and campaign, until it is cleared', () => {
    const map = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    })
    const kept = copy({ chapter: step() })
    expect(writeCloseCopy('u1', 'c1', kept)).toBe(true)
    expect(readCloseCopy('u1', 'c1')).toEqual({ ...kept, chapter: { ...step(), back: true } })
    expect(readCloseCopy('u2', 'c1')).toBeNull()
    expect(readCloseCopy('u1', 'c2')).toBeNull()
    // The date comes back with its request, so a retry never sets it twice.
    writeCloseCopy('u1', 'c1', { ...kept, next: chosen })
    expect(readCloseCopy('u1', 'c1')?.next).toEqual(chosen)
    clearCloseCopy('u1', 'c1')
    expect(map.size).toBe(0)
    map.set('rytta.session.close.u1.c1', '{"step":9}')
    expect(readCloseCopy('u1', 'c1')).toBeNull()
  })
  it('says when the device keeps nothing', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('full')
      },
    })
    expect(writeCloseCopy('u1', 'c1', copy())).toBe(false)
  })
})
