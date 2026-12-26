import { describe, expect, it } from 'vitest'
import { missing, nearLimit, newShow, paragraphs, titled, tooLong } from './content'
import { file } from './shows.fixture'

const letter = {
  kind: 'letter',
  greeting: ' A quien lea: ',
  body: 'Uno\r\ndos\n',
  signature: '',
} as const

describe('what is sent', () => {
  it('sends the words of the kind, tidy, and no other', () => {
    expect(newShow({ ...letter, title: 'no' } as never, ' Carta ', null)).toEqual({
      kind: 'letter',
      content: { greeting: 'A quien lea:', body: 'Uno\ndos', signature: '' },
      label: 'Carta',
      full_path: null,
      thumb_path: null,
      width: null,
      height: null,
    })
  })
  it('leaves the description behind when the DM changes the title it came with', () => {
    const album = { kind: 'picture', title: 'El ahogado', alt: 'El ahogado en la orilla' } as const
    expect(titled(album, 'El ahogado')).toEqual(album)
    for (const title of ['', 'Algo en la orilla'])
      expect(titled(album, title)).toEqual({ kind: 'picture', title, alt: '' })
    const note = { kind: 'note', body: 'Uno' } as const
    expect(titled(note, 'otro')).toBe(note)
  })
  it('takes the file and keeps the DM’s name within its limit', () => {
    const what = newShow({ kind: 'picture', title: '', alt: '' }, 'ñ'.repeat(130), file)
    expect(what).toMatchObject(file)
    expect(what.label).toBe('ñ'.repeat(120))
  })
  it('says which text is too long, counting letters and not their bytes', () => {
    expect(tooLong({ kind: 'note', body: 'x'.repeat(1200) })).toBeNull()
    expect(tooLong({ kind: 'note', body: '🗝'.repeat(1200) })).toBeNull()
    expect(tooLong({ kind: 'note', body: 'x'.repeat(1201) })).toBe('body')
    expect(tooLong({ ...letter, signature: 'x'.repeat(61) })).toBe('signature')
  })
  it('says what cannot be left empty', () => {
    expect(missing({ ...letter, body: ' \n ' })).toBe('body')
    expect(missing({ kind: 'note', body: '' })).toBe('body')
    expect(missing({ kind: 'card', title: ' ', body: 'x' })).toBe('title')
    const poster = { who: '', body: '', reward: '', reward_for: '', signature: '' }
    expect(missing({ kind: 'poster', title: 'Se busca', ...poster })).toBeNull()
    expect(missing({ kind: 'poster', title: '', ...poster })).toBe('title')
    expect(missing({ kind: 'picture', title: '', alt: '' })).toBeNull()
  })
  it('counts aloud only near the end', () => {
    expect(nearLimit('x'.repeat(53), 60)).toBe(false)
    expect(nearLimit('x'.repeat(54), 60)).toBe(true)
  })
})

describe('paragraphs', () => {
  it('an empty line starts one; a line break stays', () => {
    expect(paragraphs('Uno\ndos\n\ntres\n \n\ncuatro\n')).toEqual(['Uno\ndos', 'tres', 'cuatro'])
    expect(paragraphs('Uno\r\n\r\ndos')).toEqual(['Uno', 'dos'])
    expect(paragraphs('  ')).toEqual([])
  })
})
