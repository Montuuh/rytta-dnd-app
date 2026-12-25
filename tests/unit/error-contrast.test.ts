import { readFileSync } from 'node:fs'
import { DEFAULT_THEME } from '@mantine/core'
import { describe, expect, it } from 'vitest'
import { classThemeIds, classThemes } from '../../src/shared/theme/class-themes.ts'
import { materialsOf } from '../../src/shared/theme/materials.ts'

// RYT-133 review: Mantine's own field error red failed 4.5:1 in Hearth (3.56:1) and Parchment
// (2.87:1). Every scheme now takes the app's `--danger` token; this keeps it legible on every
// theme's surfaces and on the field backgrounds Mantine draws.
const css = readFileSync(new URL('../../src/app/tokens.css', import.meta.url), 'utf8')
const styles = readFileSync(new URL('../../src/app/styles.css', import.meta.url), 'utf8')
const channel = (value: number) => {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
/** The `--danger` value declared in the base block of a scheme. */
const danger = (scheme: 'dark' | 'light') => {
  const block =
    scheme === 'dark'
      ? css.slice(0, css.indexOf("html[data-mantine-color-scheme='light'] {"))
      : css.slice(css.indexOf("html[data-mantine-color-scheme='light'] {"))
  return /--danger:\s*(#[0-9a-f]{6})/i.exec(block)![1]!
}

describe('field errors use the accessible error token in every scheme', () => {
  it('points Mantine’s error colour at --danger for dark and light', () => {
    expect(styles).toMatch(
      /html\[data-mantine-color-scheme\]:root\s*\{[^}]*--mantine-color-error:\s*var\(--danger\)/,
    )
  })
  const fieldBackground: Record<'dark' | 'light', string> = {
    dark: DEFAULT_THEME.colors.dark[6]!,
    light: '#ffffff',
  }
  for (const id of classThemeIds) {
    it(`reads at 4.5:1 on ${id}`, () => {
      const { scheme, tokens } = classThemes[id]
      const error = danger(scheme)
      for (const background of [tokens.bg, tokens.surface, tokens.raised, fieldBackground[scheme]])
        expect(contrast(error, background), `${id} on ${background}`).toBeGreaterThanOrEqual(4.5)
    })
  }
})

// The failed-roll alert sits inside a tinted card: it takes the plain surface, with the error token
// for its title and the text token for its message.
const dice = readFileSync(new URL('../../src/features/dice/ui/dice.css', import.meta.url), 'utf8')
describe('the failed roll alert is legible in every theme', () => {
  it('draws on the plain surface with the error and text tokens', () => {
    const rule = /\.roll-result-alert\.mantine-Alert-root\s*\{([^}]*)\}/.exec(dice)![1]!
    expect(rule).toMatch(/--alert-bg:\s*var\(--app-surface\)/)
    expect(rule).toMatch(/background-color:\s*var\(--app-surface\)/)
    expect(dice).toMatch(
      /\.roll-result-alert \.mantine-Alert-title\s*\{[^}]*color:\s*var\(--danger\)/,
    )
    expect(dice).toMatch(
      /\.roll-result-alert \.mantine-Alert-message\s*\{[^}]*color:\s*var\(--app-text\)/,
    )
  })
  for (const id of classThemeIds)
    it(`title and message read at 4.5:1 on ${id}`, () => {
      const { scheme, tokens } = classThemes[id]
      expect(contrast(danger(scheme), tokens.surface), `${id} title`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens.text, tokens.surface), `${id} message`).toBeGreaterThanOrEqual(4.5)
    })
})

// RYT-134, RYT-272: the cast dialog's alert takes the plain surface with the error token for its title. The
// concentration marker and a chosen way of casting lie on a tint instead, and are measured on it.
const sheetCss = (file: string) =>
  readFileSync(new URL(`../../src/features/characters/ui/sheet/${file}`, import.meta.url), 'utf8')
const panel = sheetCss('panel.css')
const blocks = sheetCss('blocks.css')
const picks = sheetCss('../picks.css')
const materials = readFileSync(new URL('../../src/app/materials.css', import.meta.url), 'utf8')
/** `share` of the colour `over`, laid on `under`. */
const mixed = (over: string, under: string, share: number) => {
  const at = (hex: string, index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)
  const part = (index: number) =>
    Math.round(at(over, index) * share + at(under, index) * (1 - share))
      .toString(16)
      .padStart(2, '0')
  return `#${part(0)}${part(1)}${part(2)}`
}
describe('the casting surfaces are legible in every theme', () => {
  it('draws the alert, the marker and the choices with the tokens measured below', () => {
    const alert = /\.cast-alert\.mantine-Alert-root\s*\{([^}]*)\}/.exec(blocks)![1]!
    expect(alert).toMatch(/--alert-bg:\s*var\(--app-surface\)/)
    expect(alert).toMatch(/background-color:\s*var\(--app-surface\)/)
    expect(blocks).toMatch(/\.cast-alert \.mantine-Alert-title\s*\{[^}]*color:\s*var\(--danger\)/)
    expect(blocks).toMatch(
      /\.cast-alert \.mantine-Alert-message\s*\{[^}]*color:\s*var\(--app-text\)/,
    )
    // The marker: 16 % of the mark over the page.
    expect(panel).toMatch(
      /\.sheet-concentration,\s*\.sheet-undo\s*\{[^}]*color-mix\(in srgb, var\(--now, var\(--mark\)\) 16%/,
    )
    expect(panel).toMatch(/\.sheet-concentration-label\s*\{[^}]*color:\s*var\(--app-muted\)/)
    // A way of casting: 16 % of the metal over it while it is the one chosen.
    expect(picks).toMatch(/\.pick-note\s*\{[^}]*color:\s*var\(--app-muted\)/)
    expect(picks).toMatch(
      /\.pick-line\[data-checked\]\s*\{[^}]*background:\s*var\(--app-select-tint\)/,
    )
    expect(materials).toMatch(/--app-select-tint:\s*color-mix\(in srgb, var\(--metal-2\) 16%/)
  })
  for (const id of classThemeIds)
    it(`title, message, label and choice text read at 4.5:1 on ${id}`, () => {
      const theme = classThemes[id]
      const { scheme, tokens } = theme
      const { mark, metal2, page1, page2 } = materialsOf(id, theme)
      expect(contrast(danger(scheme), tokens.surface), `${id} title`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens.text, tokens.surface), `${id} message`).toBeGreaterThanOrEqual(4.5)
      for (const page of [page1, page2, tokens.surface])
        for (const tint of [mark, metal2]) {
          const ground = mixed(tint, page, 0.16)
          expect(contrast(tokens.muted, ground), `${id} label`).toBeGreaterThanOrEqual(4.5)
          expect(contrast(tokens.text, ground), `${id} name`).toBeGreaterThanOrEqual(4.5)
        }
    })
})
