import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes } from '@/shared/theme/class-themes'
import { materialsOf } from '@/shared/theme/materials'

// The ruler is painted with gradients, which axe leaves unmeasured: its metal and its inks are read
// from party.css, and measured here on every theme.
type Colour = [number, number, number]
const read = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Colour
const mix = (a: string, share: number, b: string) =>
  read(a).map((value, at) => value * share + read(b)[at]! * (1 - share)) as unknown as Colour
const light = (colour: Colour) => {
  const [r, g, b] = colour.map((value) => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const ratio = (a: Colour, b: Colour) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x)
  return (high! + 0.05) / (low! + 0.05)
}
type Fs = { readFileSync(path: string, encoding: 'utf8'): string }
const { readFileSync } = (await import(`node:${'fs'}`)) as Fs
const css = readFileSync('src/features/cheat-sheet/ui/party.css', 'utf8')
const coloursOf = (name: string) => {
  const value = new RegExp(`${name}: ([^;]+);`).exec(css)?.[1] ?? ''
  return (value.match(/#[0-9a-f]{6}/g) ?? []).map(read)
}
const [metal, [ink], [line]] = [
  coloursOf('--chs-metal'),
  coloursOf('--chs-metal-ink'),
  coloursOf('--chs-metal-line'),
]

describe('the brass of the ruler', () => {
  it('carries its divisions, numbers and names at 4.5:1 or more, and the mark at 3:1', () => {
    expect(metal.length).toBeGreaterThan(2)
    for (const ground of metal) {
      expect(ratio(ink!, ground)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(line!, ground)).toBeGreaterThanOrEqual(3)
    }
  })
})

describe.each(classThemeIds)('the ruler in %s', (id) => {
  const { tokens: t } = classThemes[id]
  const grounds = [t.surface, t.hero].map(read)
  it('tells the grip, the stems and the tick apart at 3:1 or more', () => {
    const { mark, leatherEdge, leather1, leather2 } = materialsOf(id, classThemes[id])
    const stem = mix(t.muted, 0.8, t.surface)
    for (const ground of grounds)
      for (const drawn of [read(leatherEdge), stem, read(mark)])
        expect(ratio(drawn, ground)).toBeGreaterThanOrEqual(3)
    expect(ratio(read(t.bg), read(mark))).toBeGreaterThanOrEqual(3)
    for (const leather of [leather1, leather2])
      expect(ratio(read(t.text), read(leather))).toBeGreaterThanOrEqual(4.5)
  })
})
