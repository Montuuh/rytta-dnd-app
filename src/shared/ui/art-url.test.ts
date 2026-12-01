import { describe, expect, it } from 'vitest'
import basics from '../../../tests/fixtures/srd/items/basic-items.json'
import magic from '../../../tests/fixtures/srd/items/magic-items.json'
import { itemPaintingUrl } from './art-url'

const base = 'https://media.rytta.app/paintings/'

describe('itemPaintingUrl', () => {
  it('finds a basic item by its storeroom key and by its library key', () => {
    expect(itemPaintingUrl('potionOfHealing')).toBe(
      `${base}items/basic/thumbs/potionOfHealing.webp`,
    )
    expect(itemPaintingUrl('potion-of-healing', 'full')).toBe(
      `${base}items/basic/potionOfHealing.webp`,
    )
  })

  it('finds an SRD magic item by its storeroom key and by its library key', () => {
    expect(itemPaintingUrl('bagOfHolding')).toBe(`${base}items/srd/thumbs/bag-of-holding.webp`)
    expect(itemPaintingUrl('bag-of-holding')).toBe(
      `${base}items/srd/thumbs/bag-of-holding.webp`,
    )
  })

  it('covers every basic and SRD magic item but the one waiting to be painted again', () => {
    const keys = [
      ...basics.items.map((item) => item.key),
      ...magic.entries.flatMap((entry) => [entry.key, String(entry.data.index.key)]),
    ]
    expect(keys.filter((key) => !itemPaintingUrl(key))).toEqual([
      'horseshoes-of-speed',
      'horseshoesOfSpeed',
    ])
  })

  it('has none for other packs, unpainted items and no key', () => {
    expect(itemPaintingUrl('tcoe--bag-of-holding')).toBeNull()
    expect(itemPaintingUrl('horseshoes-of-speed')).toBeNull()
    expect(itemPaintingUrl('tarot-deck')).toBeNull()
    expect(itemPaintingUrl(null)).toBeNull()
  })
})
