import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance, type i18n as I18n } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it } from 'vitest'
import { es } from '@/shared/i18n/es'
import type { PartyMember } from '../domain/party'
import { glanceConditionCap, glanceFaces } from '../domain/party-glance'
import { PartyGlanceRow } from './party-glance'

let i18n: I18n
beforeAll(async () => {
  i18n = createInstance()
  await i18n.use(initReactI18next).init({
    resources: { es: { translation: es } },
    lng: 'es',
    fallbackLng: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
})

let serial = 0
const member = (name: string, over: Partial<PartyMember> = {}): PartyMember => ({
  id: `00000000-0000-4000-8000-${String(++serial).padStart(12, '0')}`,
  name,
  is_own: false,
  is_assigned: true,
  shares_live: false,
  sheet_status: 'complete',
  class_key: 'ranger',
  class_label: null,
  level: 3,
  current_hp: 20,
  max_hp: 20,
  temp_hp: 0,
  armor_class: 14,
  exhaustion: 0,
  conditions: [],
  concentration: null,
  ...over,
})

const seven = () => [
  member('Bruna', { current_hp: 18, max_hp: 24 }),
  member('Sael', { current_hp: 9, max_hp: 27, conditions: ['poisoned'] }),
  member('Ilse', { current_hp: 14, max_hp: 14, concentration: 'Bendición' }),
  member('Tomás', { current_hp: 31, max_hp: 31, temp_hp: 5 }),
  member('Oriol', { sheet_status: 'draft', current_hp: null, max_hp: null }),
  member('Maren', {
    current_hp: 3,
    max_hp: 22,
    conditions: ['prone', 'frightened', 'restrained', 'stunned'],
  }),
  member('Kael de la Torre Alta del Norte', { current_hp: 0, max_hp: 30 }),
]

describe('RYT-255 party glance: the accessible names', () => {
  it('says the name, the hit points, the conditions and concentration', () => {
    const labels = glanceFaces(seven(), { t: i18n.t }).map((face) => face.label)
    expect(labels).toEqual([
      'Bruna, 18 de 24 puntos de golpe',
      'Sael, 9 de 27 puntos de golpe, envenenado',
      'Ilse, 14 de 14 puntos de golpe, concentración en Bendición',
      'Tomás, 31 de 31 puntos de golpe, +5 temporales',
      'Oriol, sin ficha',
      'Maren, 3 de 22 puntos de golpe, derribado, asustado, apresado, aturdido',
      'Kael de la Torre Alta del Norte, 0 de 30 puntos de golpe',
    ])
  })

  it('marks whose turn it is and leaves out characters with no owner', () => {
    const party = [member('Sael'), member('PNJ', { is_assigned: false })]
    const faces = glanceFaces(party, { t: i18n.t, activeCharacterId: party[0]!.id })
    expect(faces.map((face) => face.label)).toEqual(['Sael, le toca, 20 de 20 puntos de golpe'])
    expect(faces[0]?.turn).toBe(true)
  })

  it('draws two condition icons and counts the rest', () => {
    const maren = glanceFaces(seven(), { t: i18n.t })[5]!
    expect(maren.conditions).toHaveLength(glanceConditionCap)
    expect(maren.moreConditions).toBe(2)
    expect(maren.life).toMatchObject({ ratio: 14, tone: 'critical' })
  })
})

describe('RYT-255 party glance: the row with seven characters', () => {
  const render = (activeIndex: number | null) => {
    const party = seven()
    const faces = glanceFaces(party, {
      t: i18n.t,
      activeCharacterId: activeIndex === null ? null : party[activeIndex]!.id,
    })
    return renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          MemoryRouter,
          null,
          createElement(PartyGlanceRow, {
            faces,
            campaignId: 'c1',
            variant: 'standalone',
            label: 'El grupo',
            portrait: (face) => createElement('span', { 'data-portrait': face.name }),
          }),
        ),
      ),
    )
  }

  it('is one list of seven links to the sheets, in order, each named in full', () => {
    const html = render(1)
    const links = [...html.matchAll(/<a [^>]*>/g)].map(([tag]) => ({
      href: /href="([^"]+)"/.exec(tag)?.[1],
      label: /aria-label="([^"]+)"/.exec(tag)?.[1],
    }))
    expect(links).toHaveLength(7)
    expect(links[0]?.href).toMatch(/^\/campaign\/c1\/party\/0{8}-/)
    expect(links.map((link) => link.label?.split(',')[0])).toEqual([
      'Bruna',
      'Sael',
      'Ilse',
      'Tomás',
      'Oriol',
      'Maren',
      'Kael de la Torre Alta del Norte',
    ])
    expect(html.match(/<ul [^>]*aria-label="El grupo"/)).not.toBeNull()
  })

  it('puts aria-current on the one whose turn it is only', () => {
    expect(render(1).match(/aria-current="true"/g)).toHaveLength(1)
    expect(render(null)).not.toContain('aria-current')
  })

  it('draws a draft without a life line and the overflow as +n', () => {
    const html = render(null)
    expect(html.match(/class="party-meter party-glance-bar"/g)).toHaveLength(6)
    expect(html).toContain('Sin ficha')
    expect(html).toContain('>+2<')
    expect(html).toContain('data-kind="concentration"')
  })
})
