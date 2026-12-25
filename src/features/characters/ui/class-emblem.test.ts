import { describe, expect, it } from 'vitest'
import { classKeys } from '../domain/srd'
import { adventurerEmblem, classEmblem, emblemAt, faceEmblem } from '@/shared/lib/class-emblem'
import { paintingPath } from '@/shared/lib/paintings'

const files = new Set(Object.keys(import.meta.glob('/art/paintings/classes/**/*.webp')))
const tarot = 'e9712236--tarot-master'
const picture = 'https://files.rytta.app/public/pack/one.webp'

describe('the emblem of a class', () => {
  it('has its painting for every SRD class and the Tarot Master, and every file is there', () => {
    const emblems = [...classKeys, tarot].map((key) => classEmblem(key))
    expect(new Set(emblems.map((one) => one?.full)).size).toBe(classKeys.length + 1)
    for (const one of [...emblems, adventurerEmblem])
      for (const file of [one!.thumb, one!.full])
        expect(files, file).toContain(`/art/paintings/${paintingPath(file)}`)
  })

  it('is the picture of the pack before any painting', () => {
    for (const key of ['bard', tarot, '0a1b2c3d--blood-hunter'])
      expect(faceEmblem(key, picture)).toEqual({ thumb: picture, full: picture })
  })

  it('is nobody’s for an own class or a pack class without a picture: a token gets no badge', () => {
    for (const key of ['custom', '0a1b2c3d--blood-hunter', 'tarot-master', '', null, undefined])
      expect(classEmblem(key)).toBeNull()
  })
})

describe('the face of a character without a portrait', () => {
  it('is the emblem of their class, or the adventurer', () => {
    expect(faceEmblem('bard')).toEqual(classEmblem('bard'))
    expect(emblemAt(faceEmblem(tarot), 300)).toMatch(/classes\/tarot-master\.webp$/)
    for (const key of ['custom', '0a1b2c3d--blood-hunter', '', null])
      expect(faceEmblem(key)).toBe(adventurerEmblem)
  })

  it('is nobody’s while the class is not known: the initial stays', () => {
    expect(faceEmblem(undefined)).toBeNull()
    expect(emblemAt('waiting', 72)).toBeNull()
  })

  it('keeps the initial under 36px and takes the large file where the thumbnail would blur', () => {
    const bard = classEmblem('bard')!
    expect(emblemAt(bard, 35)).toBeNull()
    expect(emblemAt(bard, 36)).toBe(bard.thumb)
    expect(emblemAt(bard, 56)).toBe(bard.thumb)
    expect(emblemAt(bard, 72)).toBe(bard.full)
    expect(emblemAt(null, 72)).toBeNull()
  })
})
