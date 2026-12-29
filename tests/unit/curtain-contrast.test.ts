import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes, primaryShade } from '../../src/shared/theme/class-themes.ts'

// RYT-266: the curtains stay dark in every theme, so they set some of the theme's colours again. A filled
// action takes three (its fill, its hover and its ink): a curtain that sets one and leaves another to
// a light theme draws dark on dark, or white on amber.
const read = (path: string) => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8')
const curtains = {
  'the viewer of a picture and of what is shown': ['shared/ui/image-viewer.css', '.image-viewer'],
  'the viewer of the Album': ['features/chronicles/ui/chronicles.css', '.chr-viewer-main'],
  'the wood things lie on': ['shared/ui/wood.css', '.wood'],
} as const

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
describe('the materials on the places that stay dark (RYT-270)', () => {
  it('are Hearth’s, whatever the theme is', () => {
    const css = read('app/materials.css')
    const places = css.slice(css.indexOf(':root'), css.indexOf('{')).split(/,\s*/)
    for (const [, selector] of Object.values(curtains))
      expect(places.map((p) => p.trim())).toContain(selector)
  })
})

/** The custom properties of a rule, with those that point at another of the same rule, or of `root`, resolved. */
function propertiesOf(path: string, selector: string, root?: (name: string) => string | undefined) {
  const css = read(path)
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  const rule = css.slice(start, css.indexOf('\n}', start))
  const own = new Map(
    [...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!.trim()]),
  )
  return (name: string) => {
    const value = own.get(name)
    const other = /^var\((--[\w-]+)\)$/.exec(value ?? '')?.[1]
    return other ? (own.get(other) ?? root?.(other)) : value
  }
}

// The inks of a notice are the theme's: a light theme's red is 2:1 on the wood (RYT-271).
describe('what a notice says by its colour on the wood', () => {
  const own = propertiesOf('shared/ui/wood.css', '.wood')
  for (const tone of ['--danger', '--warn', '--success', '--info'])
    it(`${tone} reads in every theme`, () => {
      expect(own(tone), 'its own').toMatch(/^#[0-9a-f]{6}$/)
      expect(contrast(own(tone)!, own('--wood-ground')!)).toBeGreaterThanOrEqual(4.5)
      expect(own(`${tone}-soft`), 'its tint').toBeDefined()
    })
})

// The plates over the DM's map are dark in every theme too: a light theme's grounds left cream letters on
// cream, and its red could not be read (RYT-281).
describe('the plates over the map', () => {
  const map = 'features/tabletop/ui/tabletop.css'
  const own = propertiesOf(map, '.tt-float', propertiesOf(map, ':root'))
  const grounds = ['--app-bg', '--app-surface', '--app-raised', '--app-hover']
  for (const ink of ['--app-text', '--app-muted', '--danger', '--success', '--warn', '--info'])
    it(`${ink} reads on every ground of theirs`, () => {
      for (const ground of grounds)
        expect(contrast(own(ink)!, own(ground)!), ground).toBeGreaterThanOrEqual(4.5)
    })
})

for (const [name, [path, selector]] of Object.entries(curtains))
  describe(`a filled action on ${name}`, () => {
    const own = propertiesOf(path, selector)
    for (const id of classThemeIds)
      it(`reads on ${id}`, () => {
        const { palette, scheme, tokens } = classThemes[id]
        const shade = primaryShade[scheme]
        const ink = own('--app-on-accent') ?? tokens.onAccent
        const fill = own('--mantine-primary-color-filled') ?? palette[shade]!
        const hover = own('--mantine-primary-color-filled-hover') ?? palette[shade + 1]!
        expect(contrast(ink, fill), 'at rest').toBeGreaterThanOrEqual(4.5)
        expect(contrast(ink, hover), 'under the pointer').toBeGreaterThanOrEqual(4.5)
      })
  })
