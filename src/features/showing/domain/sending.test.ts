import { describe, expect, it } from 'vitest'
import { newShow } from './content'
import { arrivedShow, fateOf, isRefusal, knownAfter } from './sending'
import { bruna, dmShows, file, ilse, liveRow, showId } from './shows.fixture'

const note = newShow({ kind: 'note', body: 'No bajéis por la escalera.' }, 'Nota', null)
const forBruna = { for_all: false, people: [{ user_id: bruna, state: 'waiting' }] }
const noteRow = (change = {}) =>
  liveRow({
    kind: 'note',
    content: { body: 'No bajéis por la escalera.' },
    picture: null,
    ...change,
  })
const nothing = new Set<string>()

describe('what is known of something sent', () => {
  it('only the word of the database is a refusal', () => {
    expect(['P0001', '42501', '22023', 'PGRST202'].map(isRefusal)).toEqual([true, true, true, true])
    expect(['08006', '57P01', 'PGRST003', '', undefined, 503].map(isRefusal)).toEqual(
      Array(6).fill(false),
    )
  })
  it('a try that never left does not clear the doubt of the one that did', () => {
    expect(knownAfter(true, 'offline')).toBe('lost')
    expect(knownAfter(true, 'forbidden')).toBe('lost')
    expect(knownAfter(true, 'people')).toBe('people')
    expect(knownAfter(false, 'offline')).toBe('offline')
  })
})

describe('whether it arrived', () => {
  it('a picture, by the address of its own copy', () => {
    const what = newShow({ kind: 'picture', title: '', alt: '' }, 'Ahogado', file)
    expect(arrivedShow({ what, people: null }, nothing, dmShows([liveRow()]))?.id).toBe(showId)
    const other = { ...what, full_path: file.full_path.replace('full', 'other') }
    expect(arrivedShow({ what: other, people: null }, nothing, dmShows([liveRow()]))).toBeNull()
  })
  it('words, by themselves and by for whom', () => {
    const now = dmShows([noteRow(forBruna)])
    expect(arrivedShow({ what: note, people: [bruna] }, nothing, now)?.id).toBe(showId)
    expect(arrivedShow({ what: note, people: null }, nothing, now)).toBeNull()
    expect(arrivedShow({ what: note, people: [ilse] }, nothing, now)).toBeNull()
    const said = { ...note, content: { body: 'Corred.' } }
    expect(arrivedShow({ what: said, people: [bruna] }, nothing, now)).toBeNull()
  })
  it('is in doubt until the list has it, or is read with nothing on its way', () => {
    const sent = { input: { what: note, people: null }, before: nothing, at: 100_000 }
    const none = dmShows([])
    expect(fateOf(sent, { now: undefined, readAt: 0 })).toBe('doubt')
    expect(fateOf(sent, { now: none, readAt: 101_000 })).toBe('doubt')
    expect(fateOf(sent, { now: none, readAt: 121_000 })).toBe('over')
    // Having arrived is not the same as having nothing to remember.
    expect(fateOf(sent, { now: dmShows([noteRow()]), readAt: 101_000 })).toBe('arrived')
    expect(fateOf(sent, { now: dmShows([noteRow()]), readAt: 500_000 })).toBe('arrived')
  })
  it('never one that was already there', () => {
    const now = dmShows([noteRow()])
    expect(arrivedShow({ what: note, people: null }, null, now)).toBeNull()
    expect(arrivedShow({ what: note, people: null }, new Set([showId]), now)).toBeNull()
    expect(
      arrivedShow({ what: { again: showId }, people: null }, new Set([showId]), now),
    ).toBeNull()
  })
  it('one shown again, as the new one there is', () => {
    const now = dmShows([noteRow()])
    expect(arrivedShow({ what: { again: bruna }, people: null }, nothing, now)?.id).toBe(showId)
  })
})
