import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Linker } from '../domain/linker'
import { GlossaryContext, type GlossaryContextValue } from './glossary-context'
import { GlossaryText, RulesText } from './term'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

/** Links every "prone" and "stunned", and knows the spell "Bless" by its whole name. */
const linker: Linker = {
  link: (text) =>
    text
      .split(/(prone|stunned)/)
      .filter(Boolean)
      .map((part) => (/^(prone|stunned)$/.test(part) ? { text: part, id: part } : { text: part })),
  lookup: (name) => (name === 'Bless' ? 'bless' : null),
}
const html = (part: typeof GlossaryText | typeof RulesText, text: string) =>
  renderToStaticMarkup(
    createElement(
      GlossaryContext,
      { value: { linker, catalog: null } as unknown as GlossaryContextValue },
      createElement(part, { text }),
    ),
  )
const held = (markup: string) =>
  [...markup.matchAll(/<span class="glossary-held">(.*?)<\/span>/g)].map((match) =>
    match[1]!.replace(/<[^>]*>/g, ''),
  )
const words = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')

describe('a term keeps the punctuation that touches it', () => {
  it.each([
    ['You are prone.', ['prone.']],
    ['Not (prone), nor stunned: gone', ['(prone),', 'stunned:']],
    ['prone', []],
    ['prone and stunned fall', []],
    ['"prone""stunned"', ['&quot;prone&quot;&quot;', 'stunned&quot;']],
  ])('%s', (text, expected) => {
    const markup = html(GlossaryText, text)
    expect(held(markup)).toEqual(expected)
    expect(words(markup)).toBe(text)
  })

  it('also after a whole name in emphasis', () => {
    const markup = html(RulesText, 'Cast *Bless*. It ends if you are prone.')
    expect(held(markup)).toEqual(['Bless.', 'prone.'])
    expect(words(markup)).toBe('Cast Bless. It ends if you are prone.')
  })
})
