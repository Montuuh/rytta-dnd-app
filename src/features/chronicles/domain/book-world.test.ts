import { describe, expect, it } from 'vitest'
import { bookDocSchema, bookNoteSchema, flatten, refsOf, type BookDoc, type BookNote } from './book'
import { blockAbove, changedPeople, groupChanges, placeNotes, worldChanges } from './book-world'
import type { Fact, Person } from './chronicle'
import type { Plot, Thread } from './threads'

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const author = { id: id(), name: 'pina' }
const chapterId = id()

const para = (blockId: string, text = 'x') => ({
  type: 'paragraph' as const,
  attrs: { id: blockId },
  content: [{ type: 'text' as const, text }],
})
const doc = (...ids: string[]): BookDoc => ({ type: 'doc', content: ids.map((i) => para(i)) })

const note = (over: Partial<BookNote>): BookNote => ({
  id: id(),
  chapter_id: chapterId,
  block_id: 'p1',
  place_index: 0,
  place: 'margin',
  colour: 'yellow',
  body: 'Ojo',
  dm_only: false,
  revision: 1,
  created_by: author,
  updated_by: author,
  created_at: '2026-12-04T10:00:00Z',
  updated_at: '2026-12-04T10:00:00Z',
  ...over,
})
const fact = (over: Partial<Fact>): Fact => ({
  id: id(),
  person_id: id(),
  kind: 'status',
  status: 'alive',
  body: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-04T10:00:00Z',
  updated_by: null,
  ...over,
})
const person = (over: Partial<Person>): Person => ({
  id: id(),
  name: 'Celia',
  kind: 'person',
  aliases: [],
  role: '',
  description: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  archived: false,
  revision: 1,
  updated_at: '2026-12-04T10:00:00Z',
  updated_by: null,
  note: null,
  facts: [],
  portrait: null,
  ...over,
})
const thread = (over: Partial<Thread>): Thread => ({
  id: id(),
  from_person: id(),
  to_person: id(),
  kind_id: id(),
  motive: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-04T10:00:00Z',
  updated_by: author,
  ...over,
})
const plot = (over: Partial<Plot>): Plot => ({
  id: id(),
  body: 'La gaviota volverá',
  people: [],
  from_episode: 1,
  closed_episode: null,
  x: 0,
  y: 0,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-04T10:00:00Z',
  updated_by: author,
  ...over,
})

describe('placeNotes', () => {
  it('keeps a note on its block wherever the block moved', () => {
    const placed = placeNotes(doc('p3', 'p1', 'p2'), [note({ block_id: 'p1', place_index: 0 })])
    expect([...placed.keys()]).toEqual(['p1'])
    expect(placed.get('p1')?.[0]?.orphan).toBe(false)
  })

  it('shows a note whose block was deleted near its old place, marked orphan', () => {
    const placed = placeNotes(doc('p1', 'p2', 'p3'), [
      note({ block_id: 'gone', place_index: 1 }),
      note({ block_id: 'gone2', place_index: 40 }),
      note({ block_id: 'gone3', place_index: -3 }),
    ])
    expect(placed.get('p2')?.[0]?.orphan).toBe(true)
    expect(placed.get('p3')?.[0]?.orphan).toBe(true)
    expect(placed.get('p1')?.[0]?.orphan).toBe(true)
  })

  it('keeps several notes on one block in order and drops notes of an empty chapter', () => {
    const a = note({ block_id: 'p1' })
    const b = note({ block_id: 'p1' })
    expect(
      placeNotes(doc('p1'), [a, b])
        .get('p1')
        ?.map((e) => e.note.id),
    ).toEqual([a.id, b.id])
    expect(placeNotes(doc(), [a]).size).toBe(0)
  })
})

describe('blockAbove', () => {
  it('anchors above a block that still exists, or above the old place of a deleted one', () => {
    const d = doc('p1', 'p2', 'p3')
    expect(blockAbove(d, 'p3', 0)).toEqual({ id: 'p2', index: 1 })
    expect(blockAbove(d, 'gone', 2)).toEqual({ id: 'p2', index: 1 })
    expect(blockAbove(d, 'gone', 99)).toEqual({ id: 'p3', index: 2 })
  })

  it('falls back to the first block at the top, and to nothing in an empty chapter', () => {
    expect(blockAbove(doc('p1', 'p2'), 'p1', 0)).toEqual({ id: 'p1', index: 0 })
    expect(blockAbove(doc(), 'gone', 3)).toBeNull()
  })
})

describe('worldChanges', () => {
  it('lists what happened at the episode only, and nothing without an episode', () => {
    const andy = person({
      name: 'Andy',
      first_episode: 10,
      facts: [
        fact({ kind: 'status', status: 'dead', from_episode: 10 }),
        fact({ kind: 'milestone', body: 'Juró venganza', from_episode: 10 }),
        fact({ kind: 'status', from_episode: 9 }),
      ],
    })
    const archived = person({ first_episode: 10, archived: true })
    const t = thread({ from_episode: 10 })
    const ended = thread({ from_episode: 2, until_episode: 10 })
    const opened = plot({ from_episode: 10 })
    const closed = plot({ from_episode: 3, closed_episode: 10 })
    const changes = worldChanges(10, [andy, archived], [t, ended, thread({})], [opened, closed])
    expect(changes.map((c) => c.kind)).toEqual([
      'appears',
      'status',
      'milestone',
      'thread',
      'thread',
      'plot',
      'plot',
    ])
    expect(changes.filter((c) => c.kind === 'thread').map((c) => c.ended)).toEqual([false, true])
    expect(changes.filter((c) => c.kind === 'plot').map((c) => c.closed)).toEqual([false, true])
    expect(worldChanges(null, [andy], [t], [opened])).toEqual([])
  })

  it('marks only people whose own story changed', () => {
    const andy = person({ first_episode: 4 })
    const t = thread({ from_episode: 4 })
    const p = plot({ from_episode: 4, people: [id()] })
    const ids = changedPeople(worldChanges(4, [andy], [t], [p]))
    expect(ids).toEqual(new Set([andy.id]))
  })

  it('gathers each person once and the threads and plots apart', () => {
    const andy = person({ first_episode: 4 })
    const t = thread({ from_episode: 4 })
    const gone = thread({ until_episode: 4 })
    const p = plot({ from_episode: 4 })
    const groups = groupChanges(worldChanges(4, [andy], [t, gone], [p]))
    expect(groups.people).toHaveLength(1)
    expect(groups.people[0]!.first).toBe(true)
    expect(groups.started).toEqual([t])
    expect(groups.ended).toEqual([gone])
    expect(groups.opened).toEqual([p])
    expect(groups.closed).toEqual([])
  })
})

describe('special blocks', () => {
  const plotId = id()
  const factId = id()
  const who = id()
  const body = {
    type: 'doc',
    content: [
      {
        type: 'dialogue',
        attrs: { id: 'd1xxxx', person: who },
        content: [{ type: 'text', text: 'No.' }],
      },
      {
        type: 'letter',
        attrs: { id: 'l1xxxx', heading: 'A la Gaviota', signature: 'M.' },
        content: [para('l2xxxx', 'Ven sola.')],
      },
      { type: 'prophecy', attrs: { id: 'q1xxxx', plot: plotId, card: 'La Torre' } },
      {
        type: 'roll',
        attrs: { id: 'r1xxxx', die: 20, result: 21, natural: 20, check: 'Sigilo', person: who },
        content: [{ type: 'text', text: 'cruzar el patio' }],
      },
      { type: 'milestone', attrs: { id: 'm1xxxx', fact: factId } },
      { type: 'chapterThreads', attrs: { id: 't1xxxx' } },
    ],
  }

  it('parses every block and collects the people, plots and facts it names', () => {
    const parsed = bookDocSchema.parse(body)
    const refs = refsOf(parsed)
    expect(refs.people).toEqual(new Set([who]))
    expect(refs.plots).toEqual(new Set([plotId]))
    expect(refs.facts).toEqual(new Set([factId]))
    const flat = flatten(parsed, () => 'Andy')
    expect(flat.map((b) => b.text)).toContain('Andy: No.')
    expect(flat.map((b) => b.text)).toContain('Andy · Sigilo d20 = 21 — cruzar el patio')
  })

  it('refuses a natural above the die, unknown dice and extra attributes', () => {
    const roll = (attrs: object) => ({ type: 'doc', content: [{ type: 'roll', attrs }] })
    const ok = { id: 'r1xxxx', die: 6, result: 3 }
    expect(bookDocSchema.safeParse(roll(ok)).success).toBe(true)
    expect(bookDocSchema.safeParse(roll({ ...ok, natural: 7 })).success).toBe(false)
    expect(bookDocSchema.safeParse(roll({ ...ok, die: 7 })).success).toBe(false)
    expect(bookDocSchema.safeParse(roll({ ...ok, html: '<b>' })).success).toBe(false)
  })

  it('accepts a note anchored to a block and refuses an unknown colour', () => {
    const n1 = note({})
    expect(bookNoteSchema.safeParse(n1).success).toBe(true)
    expect(bookNoteSchema.safeParse({ ...n1, colour: 'red' }).success).toBe(false)
  })
})
