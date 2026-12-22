import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classThemeIds,
  classThemes,
  type ColorSchemeName,
} from '../../src/shared/theme/class-themes.ts'

// RYT-249: the edge of a field and the switch, measured in every theme from the rules that draw them.
const css = readFileSync(new URL('../../src/app/styles.css', import.meta.url), 'utf8')

type Rgb = readonly [number, number, number]
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as unknown as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
/** How much muted ink the field's edge takes in a scheme, read from the stylesheet. */
const share = (scheme: ColorSchemeName) => {
  const light = css.indexOf("html[data-mantine-color-scheme='light'] {")
  const block = scheme === 'dark' ? css.slice(0, light) : css.slice(light)
  return (
    Number(
      /--app-field-border: color-mix\(in srgb, var\(--app-muted\) (\d+)%, var\(--app-border\)\)/.exec(
        block,
      )![1],
    ) / 100
  )
}

describe('the edge of a field', () => {
  it('is the one every Mantine field draws', () => {
    expect(css).toMatch(
      /\.mantine-Input-wrapper\[data-variant='default'\] \{\s*--input-bd: var\(--app-field-border\);/,
    )
  })
  for (const id of classThemeIds)
    it(`stands out at 3:1 from every surface on ${id}`, () => {
      const { scheme, tokens } = classThemes[id]
      const [ink, line, part] = [rgb(tokens.muted), rgb(tokens.border), share(scheme)]
      const edge = ink.map((v, at) => v * part + line[at]! * (1 - part)) as unknown as Rgb
      for (const surface of ['bg', 'surface', 'raised', 'hero'] as const)
        expect(contrast(edge, rgb(tokens[surface])), surface).toBeGreaterThanOrEqual(3)
    })
})

describe('the switch', () => {
  for (const id of classThemeIds)
    it(`shows its thumb on the track on ${id}`, () => {
      const { scheme, tokens } = classThemes[id]
      const off = scheme === 'dark' ? tokens.hover : tokens.raised
      expect(contrast(rgb(tokens.muted), rgb(off)), 'off').toBeGreaterThanOrEqual(6)
      // White on the Warlock's violet is 5.7:1, the most that accent allows.
      expect(contrast(rgb(tokens.onAccent), rgb(tokens.accent)), 'on').toBeGreaterThanOrEqual(
        id === 'warlock' ? 5.7 : 6,
      )
    })
})

describe('a disabled choice (RYT-182)', () => {
  it('does not take the strong ring of one that can be chosen', () => {
    const rule = /([^{}]*)\{\s*border-color: var\(--app-muted\);\s*\}/.exec(
      css.slice(css.indexOf('.mantine-Radio-radio')),
    )![1]!
    for (const selector of rule.split(/,\s*\n/)) expect(selector).toContain(':disabled')
  })
})
