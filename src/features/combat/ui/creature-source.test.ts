import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { noPackOrigins, type PackOrigins } from '@/shared/api/pack-origins'
import { creatureSource } from './creature-source'

const t = ((key: string, values: Record<string, unknown>) =>
  `${key} ${JSON.stringify(values)}`) as unknown as TFunction
const base: PackOrigins = {
  title: { en: 'Rytta', es: 'Rytta' },
  entries: new Map([
    ['creature.owlbear', 'changed'],
    ['creature.yeti', 'own'],
  ]),
}
const of = (id: string, origins: PackOrigins, pack?: string) =>
  creatureSource(t, { id, page: 167, pack, origins, language: 'es' })

describe('creatureSource', () => {
  it('cites another pack and its page, never the SRD', () => {
    expect(of('0594d9cf--aurnozci', base, 'El libro de las muchas cosas')).toBe(
      'bestiary.packPage {"page":167,"pack":"El libro de las muchas cosas"}',
    )
  })

  it('names the pack alone when it stores no page', () => {
    expect(
      creatureSource(t, {
        id: 'd81fcf21--aberrant-spirit',
        page: 0,
        pack: 'Tasha',
        origins: base,
        language: 'es',
      }),
    ).toBe('Tasha')
  })

  it('keeps the base pack lines by origin', () => {
    expect(of('wolf', base)).toBe('bestiary.srdPage {"page":167}')
    expect(of('owlbear', base)).toBe('bestiary.srdPageChanged {"page":167,"pack":"Rytta"}')
    expect(of('yeti', base)).toBe('Rytta')
  })

  it('reads as the SRD without a base pack', () => {
    expect(of('wolf', noPackOrigins)).toBe('bestiary.srdPage {"page":167}')
  })
})
