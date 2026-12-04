import { describe, expect, it } from 'vitest'
import type { BookDoc } from './book'
import {
  buildNote,
  composeProse,
  liveCode,
  mentionQuery,
  mentionedIn,
  notePieces,
  pickMention,
  plainNote,
  suggestPeople,
  tokenize,
} from './live'

const andy = '11111111-2222-4333-8444-555555555555'
const celia = '21111111-2222-4333-8444-555555555555'
const fact = '31111111-2222-4333-8444-555555555555'
const picture = '41111111-2222-4333-8444-555555555555'
const now = new Date('2026-12-04T21:30:00Z')
const picked = [
  { id: andy, name: 'Andy' },
  { id: celia, name: 'Celia Varn' },
]
const name = (id: string) => picked.find((p) => p.id === id)?.name ?? null

describe('live note mentions (RYT-218)', () => {
  it('turns picked "@Name" into tokens, longest names first, and back', () => {
    const tokens = tokenize('@Celia Varn saw @Andy and @Bob', picked)
    expect(tokens).toBe(`@{${celia}} saw @{${andy}} and @Bob`)
    expect(notePieces(tokens)).toEqual([
      { person: celia },
      { text: ' saw ' },
      { person: andy },
      { text: ' and @Bob' },
    ])
    expect(mentionedIn(`${tokens} @{${andy}}`)).toEqual([celia, andy])
    expect(plainNote(tokens, name)).toBe('Celia Varn saw Andy and @Bob')
  })

  it('finds the "@word" at the caret and puts the picked name in its place', () => {
    expect(mentionQuery('Hello @An', 9)).toEqual({ start: 6, query: 'An' })
    expect(mentionQuery('mail@host', 9)).toBeNull()
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' })
    expect(pickMention('Hi @An there', 6, 'Andy')).toEqual({ text: 'Hi @Andy there', caret: 9 })
  })

  it('suggests people by any word of the name or an alias, without accents or archived ones', () => {
    const people = [
      { name: 'Élenor', aliases: [], archived: false },
      { name: 'Lord Varn', aliases: ['El barquero'], archived: false },
      { name: 'Varnish', aliases: [], archived: true },
    ]
    expect(suggestPeople(people, 'ele').map((p) => p.name)).toEqual(['Élenor'])
    expect(suggestPeople(people, 'varn').map((p) => p.name)).toEqual(['Lord Varn'])
    expect(suggestPeople(people, 'barq').map((p) => p.name)).toEqual(['Lord Varn'])
  })

  it('reads the server and local refusals as codes', () => {
    expect(liveCode('Session closed')).toBe('closed')
    expect(liveCode('Quota exceeded')).toBe('quota')
    expect(liveCode('gone')).toBe('gone')
    expect(liveCode('TypeError: Failed to fetch')).toBe('unavailable')
  })
})

describe('building a note (RYT-218 S4 A)', () => {
  const ids = { fact, picture: null }
  const base = { picked, milestone: false, dmOnly: false, picture: false }

  it('sends a text note with its tokens and the moment it was taken', () => {
    const built = buildNote({ ...base, written: ' @Andy finds the key ' }, ids, now)
    expect(built).toEqual({
      ok: true,
      payload: {
        kind: 'text',
        body: `@{${andy}} finds the key`,
        person_id: null,
        fact_id: null,
        picture_id: null,
        dm_only: false,
        noted_at: now.toISOString(),
      },
      caption: '',
      people: [andy],
    })
  })

  it('gives a milestone to the first person named and keeps the rest as its text', () => {
    const built = buildNote(
      { ...base, milestone: true, dmOnly: true, written: '@Andy: swears revenge on @Celia Varn' },
      ids,
      now,
    )
    expect(built.ok && built.payload).toMatchObject({
      kind: 'milestone',
      body: 'swears revenge on Celia Varn',
      person_id: andy,
      fact_id: fact,
      dm_only: true,
    })
    expect(buildNote({ ...base, milestone: true, written: 'no one' }, ids, now)).toEqual({
      ok: false,
      reason: 'person',
    })
    expect(buildNote({ ...base, milestone: true, written: '@Andy' }, ids, now)).toEqual({
      ok: false,
      reason: 'empty',
    })
  })

  it('makes the line a picture caption with the people tagged, never DM only', () => {
    const built = buildNote(
      { ...base, picture: true, dmOnly: true, written: 'The lighthouse with @Andy' },
      { fact, picture },
      now,
    )
    expect(built).toMatchObject({
      ok: true,
      payload: {
        kind: 'picture',
        body: 'The lighthouse with Andy',
        picture_id: picture,
        dm_only: false,
      },
      caption: 'The lighthouse with Andy',
      people: [andy],
    })
    expect(buildNote({ ...base, picture: true, written: '' }, { fact, picture }, now).ok).toBe(true)
  })

  it('refuses an empty or too long line', () => {
    expect(buildNote({ ...base, written: '   ' }, ids, now)).toEqual({ ok: false, reason: 'empty' })
    expect(buildNote({ ...base, written: 'x'.repeat(1001) }, ids, now)).toEqual({
      ok: false,
      reason: 'long',
    })
  })
})

describe('composing the prose proposal (RYT-218 S11 A)', () => {
  const draft: BookDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { id: 'n1aaaaaa' },
        content: [
          { type: 'mention', attrs: { id: andy } },
          { type: 'text', text: ' lands' },
        ],
      },
      { type: 'milestone', attrs: { id: 'n2aaaaaa', fact } },
      { type: 'paragraph', attrs: { id: 'n3aaaaaa' }, content: [{ type: 'text', text: 'Fog' }] },
      { type: 'picture', attrs: { id: 'n4aaaaaa', layout: 'full', pictures: [picture] } },
    ],
  }

  it('keeps the blocks, gives paragraphs the ids of the ones they replace, and names only known people', () => {
    const doc = composeProse(draft, [
      { kind: 'paragraph', block: 0, text: `In the fog @{${andy}} met @{${celia}}.` },
      { kind: 'keep', block: 1, text: '' },
      { kind: 'paragraph', block: 0, text: 'Again.' },
      { kind: 'keep', block: 3, text: '' },
    ])
    expect(doc.content).toEqual([
      {
        type: 'paragraph',
        attrs: { id: 'n1aaaaaa' },
        content: [
          { type: 'text', text: 'In the fog ' },
          { type: 'mention', attrs: { id: andy } },
          { type: 'text', text: ' met .' },
        ],
      },
      draft.content![1],
      expect.objectContaining({ type: 'paragraph', content: [{ type: 'text', text: 'Again.' }] }),
      draft.content![3],
    ])
    expect((doc.content![2]!.attrs as { id: string }).id).not.toBe('n1aaaaaa')
  })

  it('puts back a block the proposal forgot after the block before it', () => {
    const doc = composeProse(draft, [{ kind: 'paragraph', block: 0, text: 'All of it.' }])
    expect(doc.content!.map((b) => b.type)).toEqual(['paragraph', 'milestone', 'picture'])
  })

  it('ignores a keep of a paragraph or of a block that does not exist', () => {
    const doc = composeProse(draft, [
      { kind: 'keep', block: 0, text: '' },
      { kind: 'keep', block: 9, text: '' },
      { kind: 'paragraph', block: -1, text: 'New.' },
    ])
    expect(doc.content!.map((b) => b.type)).toEqual(['milestone', 'picture', 'paragraph'])
  })
})
