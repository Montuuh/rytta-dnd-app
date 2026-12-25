import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes } from '../../src/shared/theme/class-themes.ts'
import {
  contrast,
  materialCssNames,
  materialsOf,
  type Materials,
} from '../../src/shared/theme/materials.ts'

// RYT-270 (ADR 083): what a theme is made of, measured where the interface puts letters and edges on it.
type Part = keyof Materials
const inks: [Part, Part[]][] = [
  ['metalInk', ['metal1', 'metal2', 'metal3']],
  ['sunkInk', ['sunk1', 'sunk2']],
  ['waxInk', ['wax1', 'wax2']],
]
const edges: Part[] = ['metalEdge', 'leatherEdge', 'hollowEdge', 'quietLine', 'mark']

describe('the materials of a theme', () => {
  for (const id of classThemeIds) {
    const { tokens } = classThemes[id]
    const made = materialsOf(id, classThemes[id])

    it(`${id}: words read at 4.5:1 on every stop of metal, leather, wax and a sunk key`, () => {
      const pairs: [string, string, string][] = [
        ...inks.flatMap(([ink, stops]) =>
          stops.map((stop): [string, string, string] => [
            `${ink} on ${stop}`,
            made[ink],
            made[stop],
          ]),
        ),
        ...(['leather1', 'leather2', 'hollow', 'page1', 'page2'] as const).map(
          (stop): [string, string, string] => [`text on ${stop}`, tokens.text, made[stop]],
        ),
        ...(['hollow', 'page1', 'page2'] as const).map((stop): [string, string, string] => [
          `muted on ${stop}`,
          tokens.muted,
          made[stop],
        ]),
      ]
      const low = pairs.filter(([, ink, ground]) => contrast(ink, ground) < 4.5)
      expect(low).toEqual([])
    })

    it(`${id}: the thumb of a switch that is on stands out from its track`, () => {
      expect(contrast(made.metalKnob, made.metalLip)).toBeGreaterThanOrEqual(3)
      expect(contrast(made.hollowEdge, made.hollow)).toBeGreaterThanOrEqual(3)
    })

    it(`${id}: edges, lines and the mark stand out at 3:1 from the page and its surfaces`, () => {
      const low = edges
        .flatMap((edge) =>
          (['bg', 'surface', 'raised'] as const).map(
            (ground) => [edge, ground, contrast(made[edge], tokens[ground])] as const,
          ),
        )
        .filter(([, , ratio]) => ratio < 3)
      expect(low).toEqual([])
    })
  }

  it('keeps materials.css equal to Hearth (dark) and Parchment (light)', () => {
    const css = readFileSync('src/app/materials.css', 'utf8')
    const light = css.indexOf("html[data-mantine-color-scheme='light'] {")
    const read = (block: string) =>
      new Map(
        [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]),
      )
    const dark = read(css.slice(0, light))
    const both = new Map([...dark, ...read(css.slice(light))])
    for (const [part, name] of Object.entries(materialCssNames) as [Part, string][]) {
      expect(dark.get(name), `Hearth ${name}`).toBe(
        materialsOf('default', classThemes.default)[part],
      )
      expect(both.get(name), `Parchment ${name}`).toBe(
        materialsOf('parchment', classThemes.parchment)[part],
      )
    }
  })
})
