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
  it('draws the ring and the bar, and no dot on the thumb', () => {
    const rule = (selector: string) =>
      new RegExp(`\\n${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
    const ring = rule('\\.mantine-Switch-track::before')
    expect(ring).toMatch(/content: '';/)
    expect(ring).toMatch(/border: [\d.]+px solid var\(--app-muted\)/)
    const bar = rule('\\.mantine-Switch-input:checked \\+ \\.mantine-Switch-track::before')
    expect(bar).toMatch(/border-width: 0 0 0 [1-9]/)
    expect(bar).toMatch(/border-color: var\(--metal-knob\)/)
    // The only switch without them carries a drawing of its own there.
    const none = [...css.matchAll(/([^{}]*mantine-Switch-track[^{}]*::before) \{([^}]*)\}/g)]
      .filter(([, , body]) => /content: none/.test(body!))
      .map(([, selector]) => selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim())
    expect(none).toEqual([
      '.mantine-Switch-track:has(.mantine-Switch-trackLabel:not(:empty))::before',
    ])
    expect(rule('\\.mantine-Switch-thumb::before')).toMatch(/content: none/)
  })
  for (const id of classThemeIds)
    it(`shows its thumb and its ring or bar on the track on ${id}`, () => {
      const made = materialsOf(id, classThemes[id])
      expect(contrast(made.hollowEdge, made.hollow), 'off').toBeGreaterThanOrEqual(3)
      expect(contrast(classThemes[id].tokens.muted, made.hollow), 'ring').toBeGreaterThanOrEqual(6)
      expect(contrast(made.metalKnob, made.metalLip), 'on').toBeGreaterThanOrEqual(4.5)
    })
})

describe('the line in force of a list', () => {
  const rows = readFileSync(new URL('../../src/shared/ui/rows.css', import.meta.url), 'utf8')
  const share = Number(/--chosen: color-mix\(in srgb, var\(--metal-2\) (\d+)%/.exec(rows)?.[1])
  for (const id of classThemeIds)
    it(`keeps its note at 4.5:1 where it is deepest on ${id}`, () => {
      const { tokens } = classThemes[id]
      const { metal2, page1, page2 } = materialsOf(id, classThemes[id])
      const at = (hex: string, from: number) => parseInt(hex.slice(from, from + 2), 16)
      for (const ground of [tokens.bg, tokens.surface, page1, page2]) {
        const lit = [1, 3, 5].map((from) =>
          Math.round((at(metal2, from) * share + at(ground, from) * (100 - share)) / 100)
            .toString(16)
            .padStart(2, '0'),
        )
        expect(contrast(tokens.muted, `#${lit.join('')}`), ground).toBeGreaterThanOrEqual(4.5)
      }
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
