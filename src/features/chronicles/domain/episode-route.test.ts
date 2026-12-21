import { describe, expect, it } from 'vitest'
import type { CoverEntry, ToldEntry } from './cover'
import { chroniclesAt, entryPath, placePath, writeEpisodePath, writeTarget } from './episode-route'

const told: ToldEntry = {
  kind: 'chapter',
  id: '75000000-0000-4000-8000-000000000001',
  episode: 3,
  title: '',
  summary: 'S',
  cover: null,
  written: false,
  playedOn: null,
  authors: [],
  revision: 1,
}
const base = '/campaign/c/chronicles'

describe('the addresses of Crónicas (RYT-258)', () => {
  it('opens a chapter in the Libro, a summary on its page and an untold one in the editor', () => {
    const untold: CoverEntry = { kind: 'untold', episode: 4, title: '', playedOn: null }
    expect(entryPath('c', told)).toBe(`${base}/episode/${told.id}`)
    expect(entryPath('c', { ...told, written: true })).toBe(`${base}/book?c=${told.id}`)
    expect(entryPath('c', untold)).toBe(`${base}/episode/new/write?e=4`)
    expect(entryPath('c', { kind: 'recap', text: 'R' })).toBeNull()
  })
  it('names the frame of every address, the old ones too', () => {
    const at = (path: string) => chroniclesAt(`${base}${path}`)
    expect(['', '/', '/nowhere'].map(at)).toEqual(['cover', 'cover', 'cover'])
    expect(['/cast', '/album', '/book', '/threads'].map(at)).toEqual([
      'cast',
      'album',
      'book',
      'threads',
    ])
    expect(at('/episode/new/write')).toBe('episode')
    expect(placePath('c', 'cast', true)).toBe(`${base}/cast?new=1`)
    expect(placePath('c', 'threads', true)).toBe(`${base}/threads`)
  })
  it('reads back what the editor is asked to write', () => {
    expect(writeTarget(told.id, '')).toEqual({ chapterId: told.id })
    expect(writeTarget('new', '?e=4')).toEqual({ episode: 4 })
    for (const search of ['', '?e=0', '?e=x', '?e=1000', '?e=1.5'])
      expect(writeTarget('new', search)).toEqual({ episode: null })
    expect(writeEpisodePath('c', { episode: null })).toBe(`${base}/episode/new/write`)
  })
})
