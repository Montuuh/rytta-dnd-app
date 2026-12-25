import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes } from '../../src/shared/theme/class-themes.ts'
import { contrast, materialsOf } from '../../src/shared/theme/materials.ts'

// RYT-249, RYT-270: the edge of a field, the switch and a choice, measured in every theme from the tokens
// that the shared rules draw them with (the tokens themselves are in materials.test.ts).
const css = readFileSync(new URL('../../src/app/controls.css', import.meta.url), 'utf8')
const grounds = ['bg', 'surface', 'raised', 'hero'] as const

describe('the edge of a field', () => {
  it('is the one every Mantine field draws', () => {
    expect(css).toMatch(
      /\.mantine-Input-wrapper\[data-variant='default'\] \{\s*--input-bd: var\(--hollow-edge\);/,
    )
  })
  for (const id of classThemeIds)
    it(`stands out at 3:1 from every surface on ${id}`, () => {
      const { hollowEdge } = materialsOf(id, classThemes[id])
      for (const surface of grounds)
        expect(
          contrast(hollowEdge, classThemes[id].tokens[surface]),
          surface,
        ).toBeGreaterThanOrEqual(3)
    })
})

describe('the switch', () => {
  it('draws its thumb and its track with the measured tokens, off and on', () => {
    const ground = (selector: string) =>
      new RegExp(`\\n${selector} \\{[^}]*?background-color: var\\((--[\\w-]+)\\)`).exec(css)?.[1]
    const on = '\\.mantine-Switch-input:checked \\+ \\.mantine-Switch-track'
    expect(ground('\\.mantine-Switch-track')).toBe('--hollow')
    expect(ground('\\.mantine-Switch-thumb')).toBe('--hollow-edge')
    expect(ground(on)).toBe('--metal-lip')
    expect(ground(`${on} \\.mantine-Switch-thumb`)).toBe('--metal-knob')
  })
  for (const id of classThemeIds)
    it(`shows its thumb and its ring or bar on the track on ${id}`, () => {
      const made = materialsOf(id, classThemes[id])
      expect(contrast(made.hollowEdge, made.hollow), 'off').toBeGreaterThanOrEqual(3)
      expect(contrast(classThemes[id].tokens.muted, made.hollow), 'ring').toBeGreaterThanOrEqual(6)
      expect(contrast(made.metalKnob, made.metalLip), 'on').toBeGreaterThanOrEqual(4.5)
    })
})

describe('a disabled choice (RYT-182)', () => {
  it('does not take the strong ring of one that can be chosen', () => {
    const rules = [...css.matchAll(/([^{}]*)\{[^{}]*\}/g)].flatMap(([, selectors]) =>
      // The keyboard's ring is for every choice that takes the focus.
      (selectors!.includes(':focus-visible') ? '' : selectors!)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/,\s*\n/)
        .filter((one) => /mantine-(?:Checkbox-input|Radio-radio|\w+Indicator-indicator)/.test(one)),
    )
    expect(rules.length).toBeGreaterThan(7)
    for (const selector of rules)
      expect(selector).toMatch(/:not\((?::disabled|\[data-disabled\])\)/)
  })
})
