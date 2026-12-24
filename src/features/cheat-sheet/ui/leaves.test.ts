import { createElement } from 'react'
import { MantineProvider } from '@mantine/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import { en } from '@/shared/i18n/en'
import { es } from '@/shared/i18n/es'
import {
  combatSections,
  conditionLines,
  damageByLevel,
  difficulties,
  innPrices,
  objectArmor,
  objectHitPoints,
  roadSections,
  travelPace,
  type Both,
} from '../content'
import { wholeEntries } from '../content/whole-entries'
import { leafKeys } from '../domain/leaves'
import { Leaf } from './leaves'

const lines = [...combatSections, ...roadSections].flatMap((section) => section.lines)
const tables = [objectArmor, objectHitPoints, damageByLevel, innPrices]

/** Every text the leaves have to show, as the content holds it. */
const texts: Both[] = [
  ...[...combatSections, ...roadSections].flatMap(({ title }) => title ?? []),
  ...[...lines, ...conditionLines].flatMap(({ name, text }) => [name, text]),
  ...difficulties.steps.map(({ name }) => name),
  travelPace.title,
  ...travelPace.rows.flatMap(({ name, hour, day, text }) => [name, hour, day, text]),
  ...tables.flatMap(({ title, columns, rows }) => [
    title,
    // A table of pairs has no head: its title says what the number is.
    ...(rows[0]!.length > 2 ? columns : []),
    ...rows.flat().flatMap(({ text, detail }) => (detail ? [text, detail] : [text])),
  ]),
]
const distances = { es: { 5: '1,5 m', 10: '3 m' }, en: { 5: '5 ft', 10: '10 ft' } }

async function write(language: 'es' | 'en') {
  const i18n = createInstance()
  await i18n.init({
    resources: { es: { translation: es }, en: { translation: en } },
    lng: language,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
  const html = leafKeys
    .map((leaf) =>
      renderToStaticMarkup(
        createElement(
          MantineProvider,
          { env: 'test', withCssVariables: false, withGlobalClasses: false },
          createElement(I18nextProvider, { i18n }, createElement(Leaf, { leaf, active: true })),
        ),
      ),
    )
    .join(' ')
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
  return { html, text }
}

describe.each(['es', 'en'] as const)('the leaves as they are read (%s)', (language) => {
  it('hold every text of the content, with its distances written', async () => {
    const { text } = await write(language)
    for (const one of texts) {
      const written = one[language].replace(
        /\{(\d+)\}/g,
        (_, feet: '5' | '10') => distances[language][feet],
      )
      // The number of a measure is drawn apart from its unit.
      expect(text.replace(/ (?=(k?m|mph|miles)\b)/g, '')).toContain(
        written.replace(/ (?=(k?m|mph|miles)\b)/g, ''),
      )
    }
  })
  it('show neither a key, nor a gap, nor a stored distance', async () => {
    const { html, text } = await write(language)
    expect(text).not.toMatch(/\bcheat\.|\bglossary\.|[{}]|undefined|\[object/)
    expect(html).not.toMatch(/<(span|td|th|dt|dd|b|small|h3|p|button)[^>]*>\s*<\/\1>/)
  })
  it('open every rule the sheet carries whole, and no other', async () => {
    const { html } = await write(language)
    const touched = [...html.matchAll(/data-line="([^"]+)"/g)].map((match) => match[1]!)
    expect(new Set(touched).size).toBe(touched.length)
    const entries = [...lines, ...conditionLines, ...tables]
      .filter(({ id }) => touched.includes(id))
      .map(({ entry }) => entry)
    expect([...new Set(entries)].sort()).toEqual([...wholeEntries].sort())
  })
})
