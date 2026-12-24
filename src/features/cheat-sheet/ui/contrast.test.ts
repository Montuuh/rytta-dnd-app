import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes } from '@/shared/theme/class-themes'

// The leaves are painted with gradients, which axe leaves unmeasured. class-themes.test.ts already
// holds the inks against the pure tokens; these are the mixes sheet.css makes of them.
type Colour = [number, number, number]
const read = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Colour
const mix = (a: string | Colour, share: number, b: string | Colour): Colour => {
  const [one, two] = [a, b].map((colour) => (typeof colour === 'string' ? read(colour) : colour))
  return one!.map((value, at) => value * share + two![at]! * (1 - share)) as unknown as Colour
}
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

describe.each(classThemeIds)('the cheat sheet in %s', (id) => {
  const { scheme, tokens: t } = classThemes[id]
  const dark = scheme === 'dark'
  const leaf = dark
    ? [mix(t.bg, 0.4, t.surface), mix(t.hero, 0.55, t.surface), read(t.hero)]
    : [read(t.hero), read(t.bg), read(t.surface), mix(t.hero, 0.6, t.bg)]
  const bar = dark ? mix(t.bg, 0.88, '#000000') : read(t.raised)
  const picked = dark ? mix(t.accent, 0.12, t.surface) : read(t.surface)

  it('reads at 4.5:1 or more on every part of a leaf', () => {
    const inks = [t.text, t.muted, t.accent, t.accentSecondary].map(read)
    inks.push(mix(t.text, 0.76, t.muted))
    for (const ink of inks)
      for (const ground of leaf) expect(ratio(ink, ground)).toBeGreaterThanOrEqual(4.5)
  })
  it('names its leaves at 4.5:1 or more', () => {
    expect(ratio(read(t.muted), bar)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(read(t.text), bar)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(read(t.accent), picked)).toBeGreaterThanOrEqual(4.5)
  })
  it('marks the open leaf and the focus at 3:1 or more', () => {
    expect(ratio(read(t.accent), bar)).toBeGreaterThanOrEqual(3)
    for (const ground of [...leaf, bar, picked])
      expect(ratio(read(t.focus), ground)).toBeGreaterThanOrEqual(3)
  })
})
