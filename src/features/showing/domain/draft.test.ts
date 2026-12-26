import { describe, expect, it } from 'vitest'
import { contentOf, emptyDraft, readDraft, untouched } from './draft'

const wanted = 'Se busca'
const written = {
  ...emptyDraft(wanted),
  body: 'No bajéis por la escalera.',
  letter: { greeting: 'A quien lea:', signature: 'El farero' },
}

describe('what the DM was writing', () => {
  it('comes back as it was', () =>
    expect(readDraft(JSON.stringify(written), wanted)).toEqual(written))
  it('one of an older shape keeps what it can', () => {
    expect(readDraft(JSON.stringify({ body: 'Uno', paper: 'scroll' }), wanted)).toEqual({
      ...emptyDraft(wanted),
      body: 'Uno',
    })
    const odd = { paper: 'poster', body: 7, letter: 'x', poster: { title: 'Aviso', who: null } }
    expect(readDraft(JSON.stringify(odd), wanted)).toEqual({
      paper: 'poster',
      body: '',
      letter: { greeting: '', signature: '' },
      poster: { title: 'Aviso', who: '', reward: '', reward_for: '', signature: '' },
    })
  })
  it('nothing kept, or nonsense, starts empty', () => {
    for (const kept of [null, '', '{', '7', '[]', 'null'])
      expect(readDraft(kept, wanted)).toEqual(emptyDraft(wanted))
  })
  it('the text goes with whichever paper; the rest stays with its own', () => {
    expect(contentOf(written)).toEqual({ kind: 'letter', body: written.body, ...written.letter })
    expect(contentOf({ ...written, paper: 'note' })).toEqual({ kind: 'note', body: written.body })
    expect(contentOf({ ...written, paper: 'poster' })).toEqual({
      kind: 'poster',
      body: written.body,
      ...emptyDraft(wanted).poster,
    })
  })
  it('knows when nothing was written', () => {
    expect(untouched({ ...emptyDraft(wanted), paper: 'poster' }, wanted)).toBe(true)
    expect(untouched(written, wanted)).toBe(false)
    const { poster } = emptyDraft(wanted)
    expect(untouched({ ...emptyDraft(wanted), poster: { ...poster, title: 'X' } }, wanted)).toBe(
      false,
    )
  })
})
