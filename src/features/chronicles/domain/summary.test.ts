import { describe, expect, it } from 'vitest'
import type { LiveNote } from './live'
import {
  addPrompt,
  cleanSummary,
  draftFromNotes,
  promptUsed,
  shareKey,
  summaryCount,
  summaryLength,
  summaryLimit,
} from './summary'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const person = (name: string, dm_only = false, aliases: string[] = []) => ({
  id: id(),
  name,
  aliases,
  dm_only,
})
const orsa = person('Orsa')
const brau = person('Brau', true, ['El Patrón'])
const people = [orsa, brau]
const note = (body: string, over: Partial<LiveNote> = {}): LiveNote => ({
  id: id(),
  session_id: '00000000-0000-4000-8000-0000000000aa',
  kind: 'text',
  body,
  person_id: null,
  fact_id: null,
  picture: null,
  dm_only: false,
  noted_at: `2026-12-20T21:${String(++n % 60).padStart(2, '0')}:00Z`,
  created_by: null,
  created_at: '2026-12-20T21:00:00Z',
  ...over,
})
const picture = (over: Partial<NonNullable<LiveNote['picture']>>) =>
  ({ dm_only: false, people: [], ...over }) as unknown as LiveNote['picture']

describe('the box (RYT-258, H7)', () => {
  it('adds a prompt on its own line with the caret after it, and offers it once', () => {
    const met = 'A quién conocisteis'
    const first = addPrompt('El agua subió negra. \n', met)
    expect(first.text).toBe('El agua subió negra.\nA quién conocisteis: ')
    expect(first.caret).toBe(first.text.length)
    expect(promptUsed(first.text, met)).toBe(true)
    expect(promptUsed(first.text, 'Qué queda pendiente')).toBe(false)
    expect(promptUsed('No sé A quién conocisteis: a nadie', met)).toBe(false)
    expect(addPrompt('', met).text).toBe('A quién conocisteis: ')
  })
  it('counts characters as the server does and says when the limit is near or passed', () => {
    expect(summaryLength(' 🐉 ñ\r\n')).toBe(3)
    expect(cleanSummary('a\r\nb \n')).toBe('a\nb')
    const count = (length: number) => summaryCount('a'.repeat(length))
    expect(count(549)).toEqual({ count: 549, level: 'ok', excess: 0 })
    expect(count(550).level).toBe('near')
    expect(count(600).level).toBe('full')
    expect(count(612)).toEqual({ count: 612, level: 'over', excess: 12 })
  })
})

describe('the draft at close (T7)', () => {
  it('takes the shared notes in the order they were taken, with the names they mention', () => {
    const late = note('Se fue con la marea.', { noted_at: '2026-12-20T23:40:00Z' })
    const early = note(`@{${orsa.id}}  nos\nesperaba.`, { noted_at: '2026-12-20T21:00:00Z' })
    const feat = note('Enciende el faro', {
      kind: 'milestone',
      person_id: orsa.id,
      noted_at: '2026-12-20T22:00:00Z',
    })
    const photo = note('El muelle', {
      kind: 'picture',
      picture: picture({ people: [orsa.id] }),
      noted_at: '2026-12-20T22:30:00Z',
    })
    expect(draftFromNotes([late, photo, early, feat], people)).toBe(
      'Orsa nos esperaba.\nOrsa: Enciende el faro\nEl muelle\nSe fue con la marea.',
    )
  })
  it('never carries a DM-only note nor one naming someone hidden', () => {
    const kept = note('Llegamos al puerto.')
    const secret = [
      note('Miente.', { dm_only: true }),
      note(`Vimos a @{${brau.id}} en la lonja.`),
      note('Nos vigila.', { kind: 'milestone', person_id: brau.id }),
      note('La barca', { kind: 'picture', picture: picture({ people: [brau.id] }) }),
      note('El plano', { kind: 'picture', picture: picture({ dm_only: true }) }),
      // Written by hand, whatever the case, the accents or the alias.
      note('Hablamos con BRAU, el de la barca.'),
      note('Dicen que el patron no duerme.'),
      // Someone the cast no longer has.
      note(`@{${id()}} se despidió.`),
    ]
    expect(draftFromNotes([kept, ...secret], people)).toBe('Llegamos al puerto.')
    // A word that only contains the name is another word.
    expect(draftFromNotes([note('El mar está embrauecido.')], people)).not.toBe('')
  })
  it('stops at the last whole note that fits', () => {
    const long = (letter: string, length: number) => note(letter.repeat(length))
    const exact = [long('a', 300), long('b', 299)]
    expect(summaryLength(draftFromNotes(exact, people))).toBe(summaryLimit)
    expect(draftFromNotes([...exact, note('c')], people)).not.toContain('c')
    // Nothing later slips in after the cut, so the draft has no hole in the story.
    expect(draftFromNotes([long('a', 300), long('b', 301), note('c')], people)).toBe(
      'a'.repeat(300),
    )
    // A note longer than the box could never fit: it is passed over.
    expect(draftFromNotes([long('a', 700), note('c')], people)).toBe('c')
  })
  it('is empty without notes to share', () => {
    expect(draftFromNotes([], people)).toBe('')
    expect(draftFromNotes([note('', { kind: 'picture', picture: picture({}) })], people)).toBe('')
  })
})

describe('the share key', () => {
  it('goes with every save while its box is on screen, and never without it', () => {
    expect(shareKey(true)).toEqual({ share: true })
    expect(shareKey(false)).toEqual({ share: false })
    expect(shareKey(undefined)).toEqual({})
  })
})
