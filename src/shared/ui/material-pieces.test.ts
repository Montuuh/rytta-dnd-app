import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance, type i18n as I18n } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { en } from '@/shared/i18n/en'
import { es } from '@/shared/i18n/es'
import { itemPaintingUrl } from './art-url'
import { HealthTube } from './health-tube'
import { LedgerHead } from './ledger-frame'
import { slideOf } from './ledger-slide'
import { leanOf } from './leaning-paintings'
import { plateFigures } from './plate-figures'
import { PlateNumber } from './plate-number'
import { QuantityTag } from './quantity-tag'
import { gemCuts, rarityOrder } from './rarity'
import { RarityMark } from './rarity-mark'
import { Thing } from './thing'

let i18n: I18n
beforeAll(async () => {
  i18n = createInstance()
  await i18n.use(initReactI18next).init({
    resources: { es: { translation: es }, en: { translation: en } },
    lng: 'es',
    fallbackLng: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
})
const html = (element: ReactElement) =>
  renderToStaticMarkup(createElement(I18nextProvider, { i18n }, element))
const text = (element: ReactElement) => html(element).replace(/<[^>]+>/g, '')

describe('RYT-270 the health tube', () => {
  it('is decoration beside its numbers, and a picture with a name without them', () => {
    expect(html(createElement(HealthTube, { current: 3, max: 9 }))).toContain('aria-hidden="true"')
    const named = html(createElement(HealthTube, { current: 3, max: 9, label: '3 de 9' }))
    expect(named).toContain('role="img" aria-label="3 de 9"')
    expect(named).not.toContain('aria-hidden')
  })
  it('keeps an empty place while the points are not known, without a tone', () => {
    const waiting = html(createElement(HealthTube, { current: 0, max: null, tone: 'down' }))
    expect(waiting).not.toMatch(/data-tone|data-empty|health-tube-/)
  })
})

describe('RYT-270 the stamped plate', () => {
  it('stamps one to three figures with the true minus', () => {
    expect([7, 21, 120, 4000, -2, 0].map(plateFigures)).toEqual([
      '7',
      '21',
      '120',
      '999',
      '−2',
      '0',
    ])
  })
  it('says its word, and shows a dash or what its owner puts while there is no number', () => {
    const word = 'Iniciativa'
    expect(text(createElement(PlateNumber, { value: 21, word }))).toBe('Iniciativa 21')
    expect(text(createElement(PlateNumber, { value: 2, word, withSign: true }))).toBe(
      'Iniciativa +2',
    )
    expect(text(createElement(PlateNumber, { value: null, word }))).toBe('Iniciativa–')
    expect(text(createElement(PlateNumber, { value: null, word }, 'Sin tirar'))).toBe('Sin tirar')
  })
})

describe('RYT-270 rarity and quantity', () => {
  it('cuts every rarity in another outline', () => {
    expect(new Set(rarityOrder.map((rarity) => gemCuts[rarity].outline)).size).toBe(6)
  })
  it('keeps the word for a screen reader when it is not shown, in both languages', async () => {
    const mark = createElement(RarityMark, { rarity: 'very_rare', iconOnly: true })
    expect(html(mark)).toContain('<span class="visually-hidden">Muy raro</span>')
    await i18n.changeLanguage('en')
    expect(text(mark)).toBe('Very rare')
    expect(text(createElement(QuantityTag, { value: 3 }))).toBe('Quantity: 3')
    await i18n.changeLanguage('es')
    expect(text(createElement(QuantityTag, { value: 3 }))).toBe('Cantidad: 3')
  })
  it('never tags a single thing', () => {
    expect(html(createElement(QuantityTag, { value: 1 }))).toBe('')
  })
})

describe('RYT-270 the ledger', () => {
  it('says when it slides, when it was slid and when more waits', () => {
    const box = (scrollLeft: number, scrollWidth = 500) => ({
      scrollLeft,
      scrollWidth,
      clientWidth: 300,
    })
    expect(slideOf(box(0, 300.6))).toEqual({ slides: false, moved: false, more: false })
    expect(slideOf(box(0))).toEqual({ slides: true, moved: false, more: true })
    expect(slideOf(box(90))).toEqual({ slides: true, moved: true, more: true })
    expect(slideOf(box(199.5))).toEqual({ slides: true, moved: true, more: false })
  })
  it('marks only the head in force', () => {
    const head = (sorted: 'ascending' | 'descending' | null) =>
      html(createElement(LedgerHead, { sorted, onSort: () => {} } as never, 'Peso'))
    expect(head('descending')).toMatch(/aria-sort="descending".*<svg/)
    expect(head(null)).not.toMatch(/aria-sort|<svg/)
  })
})

describe('RYT-270 a thing without a frame', () => {
  const painting = (src: string, standIn = false) =>
    html(createElement(Thing, { image: { kind: 'painting', src, standIn }, size: 40 }))
  it('cuts along itself what lies from corner to corner, thumbnail or not', () => {
    expect(leanOf(itemPaintingUrl('longbow')!)).toBe('thin')
    expect(leanOf(itemPaintingUrl('longbow', 'full')!)).toBe('thin')
    expect(leanOf(itemPaintingUrl('arrows')!)).toBe('broad')
    expect(leanOf(itemPaintingUrl('shield')!)).toBeNull()
    expect(leanOf('blob:https://rytta.app/1')).toBeNull()
    expect(painting(itemPaintingUrl('longbow')!)).toContain('data-lean="thin"')
    expect(painting('/art/items/weapon.webp', true)).not.toContain('data-lean')
  })
  it('shows the glyph only without any picture', () => {
    const glyph = createElement('i')
    expect(html(createElement(Thing, { image: null, glyph }))).toContain('<i>')
    expect(
      html(createElement(Thing, { image: { kind: 'photo', src: 'blob:a' }, glyph })),
    ).not.toContain('<i>')
  })
  it('opens only an uploaded picture', () => {
    const viewable = 'Escudo'
    const photo = createElement(Thing, { image: { kind: 'photo', src: 'blob:a' }, viewable })
    expect(html(photo)).toContain('aria-label="Ver la imagen de Escudo"')
    const own = createElement(Thing, { image: { kind: 'painting', src: 'a.webp' }, viewable })
    expect(html(own)).not.toContain('<button')
  })
  it('has no light under a common thing', () => {
    const glow = (rarity: 'common' | 'rare') =>
      html(createElement(Thing, { image: null, glow: rarity }))
    expect(glow('common')).not.toContain('data-rarity')
    expect(glow('rare')).toContain('data-rarity="rare"')
  })
})
