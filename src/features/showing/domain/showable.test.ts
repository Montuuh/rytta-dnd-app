import { describe, expect, it } from 'vitest'
import { newShow } from './content'
import { albumShowable, guarded, namedShowable, photoWords } from './showable'
import { campaignId, file } from './shows.fixture'

const picture = {
  ...file,
  caption: ' El faro, desde la barca ',
  alt: 'Un faro apagado',
}
const album = { src: 'blob:faro', unnamed: 'Imagen' }

describe('which words travel', () => {
  it('an Album picture Players may see: its caption and its alternative text', () =>
    expect(albumShowable(picture, { ...album, playersRead: true })).toEqual({
      source: { bucket: 'chronicle-pictures', full: file.full_path, thumb: file.thumb_path },
      src: 'blob:faro',
      title: 'El faro, desde la barca',
      alt: 'Un faro apagado',
      label: 'El faro, desde la barca',
      width: 1024,
      height: 768,
    }))
  it('one only the DM sees: none, and the DM still knows which it is', () => {
    expect(albumShowable(picture, { ...album, playersRead: false })).toMatchObject({
      title: '',
      alt: '',
      label: 'El faro, desde la barca',
    })
    expect(
      albumShowable({ ...picture, caption: ' ' }, { ...album, playersRead: false }).label,
    ).toBe('Imagen')
  })
  it.each([
    ['an item', { bucket: 'item-images', full: `public/${campaignId}/a/b.webp` }],
    ['a creature', { bucket: 'paintings', full: 'bestiary/art/merrow.webp' }],
    ['a portrait', { bucket: 'character-portraits', full: `public/${campaignId}/a/b.webp` }],
    ['a person of Crónicas', { bucket: 'chronicle-pictures', full: file.full_path }],
  ] as const)('%s: none, its name stays with the DM', (_what, source) => {
    const what = guarded(namedShowable('Ahogado', { source, src: null }))
    expect(what).toMatchObject({ title: '', alt: '', label: 'Ahogado' })
    const { label: _label, ...sent } = newShow(
      { kind: 'picture', title: what.title, alt: what.alt },
      what.label,
      file,
    )
    expect(JSON.stringify(sent)).not.toContain('Ahogado')
  })
  it('a photo: none', () =>
    expect(photoWords('Foto')).toEqual({ title: '', alt: '', label: 'Foto' }))
  it('a screen that hands over a name by mistake is corrected', () =>
    expect(
      guarded({
        source: { bucket: 'paintings', full: 'bestiary/art/merrow.webp' },
        src: null,
        title: 'Ahogado',
        alt: 'Un ahogado',
        label: 'Ahogado',
      }),
    ).toMatchObject({ title: '', alt: '', label: 'Ahogado' }))
})
