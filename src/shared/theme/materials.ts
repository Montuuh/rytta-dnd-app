import type { ClassThemeId, ColorSchemeName, ThemeTokens } from './class-themes.ts'

/**
 * RYT-270 (ADR 083): the materials of a theme, made from its colours. Metal comes from the accent, leather,
 * hollow and page from the surfaces, and the rules from both. Hearth and Parchment are drawn by hand
 * (src/app/materials.css mirrors them); every other theme is this function plus what it changes in
 * `drawn`. Only the generator of class-themes.css and the tests run it: the app reads the CSS.
 */
export const materialCssNames = {
  metal1: '--metal-1',
  metal2: '--metal-2',
  metal3: '--metal-3',
  metalEdge: '--metal-edge',
  metalLip: '--metal-lip',
  metalInk: '--metal-ink',
  metalHi: '--metal-hi',
  metalLetter: '--metal-letter',
  /** A small piece of metal on a dark track: the thumb of a switch that is on. */
  metalKnob: '--metal-knob',
  leather1: '--leather-1',
  leather2: '--leather-2',
  leatherEdge: '--leather-edge',
  leatherLip: '--leather-lip',
  leatherHi: '--leather-hi',
  leatherCut: '--leather-cut',
  sunk1: '--sunk-1',
  sunk2: '--sunk-2',
  sunkInk: '--sunk-ink',
  wax1: '--wax-1',
  wax2: '--wax-2',
  waxEdge: '--wax-edge',
  waxLip: '--wax-lip',
  waxInk: '--wax-ink',
  hollow: '--hollow',
  hollowEdge: '--hollow-edge',
  page1: '--page-1',
  page2: '--page-2',
  rule: '--rule',
  hairline: '--hairline',
  quietLine: '--quiet-line',
  mark: '--mark',
  cast: '--cast',
} as const
export type Materials = Record<keyof typeof materialCssNames, string>

type Lch = { l: number; c: number; h: number }

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const channels = (hex: string) =>
  [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255)) as [
    number,
    number,
    number,
  ]

function toLch(hex: string): Lch {
  const [r, g, b] = channels(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(x, y),
    h: Math.atan2(y, x),
  }
}

/** The nearest colour a screen can draw: chroma gives way, never lightness or hue. */
function toHex({ l, c, h }: Lch): string {
  for (let chroma = c; ; chroma -= 0.004) {
    const [x, y] = [Math.max(chroma, 0) * Math.cos(h), Math.max(chroma, 0) * Math.sin(h)]
    const p = (l + 0.3963377774 * x + 0.2158037573 * y) ** 3
    const q = (l - 0.1055613458 * x - 0.0638541728 * y) ** 3
    const r = (l - 0.0894841775 * x - 1.291485548 * y) ** 3
    const rgb = [
      4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * r,
      -1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * r,
      -0.0041960863 * p - 0.7034186147 * q + 1.707614701 * r,
    ]
    if (chroma <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005))
      return `#${rgb
        .map((v) => Math.round(gamma(Math.min(1, Math.max(0, v))) * 255))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')}`
  }
}

const luminance = (hex: string) => {
  const [r, g, b] = channels(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2.x contrast between two opaque colours. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Moves a colour away from the grounds, a little at a time, until it stands out from all of them. */
function standOut(from: Lch, grounds: string[], least: number, step: 1 | -1): string {
  for (let l = from.l; l > 0 && l < 1; l += step * 0.005) {
    const hex = toHex({ ...from, l })
    if (grounds.every((ground) => contrast(hex, ground) >= least)) return hex
  }
  return step > 0 ? '#ffffff' : '#000000'
}

const alpha = (hex: string, part: number) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(' ')} / ${part})`

/** A little over the limit, so that rounding never takes a pair under it. */
const edgeRatio = 3.05

function dark(tokens: ThemeTokens): Materials {
  const [accent, raised, border] = [
    toLch(tokens.accent),
    toLch(tokens.raised),
    toLch(tokens.border),
  ]
  const grounds = [tokens.bg, tokens.surface, tokens.raised]
  // Gold turns to amber in its shade; a yellow that only got darker would be olive.
  const turn = accent.h > 1.2 && accent.h < 2 ? 0.75 : 0
  const metal = (l: number, share: number) =>
    toHex({ l, c: Math.min(accent.c, 0.15) * share, h: accent.h - turn * Math.max(0, 0.8 - l) })
  const leather = (l: number, share: number) => toHex({ l, c: raised.c * share, h: border.h })
  const metalInk = toHex({ l: 0.175, c: Math.min(accent.c * 0.25, 0.03), h: accent.h })
  const edge = (l: number, c: number, h: number) => standOut({ l, c, h }, grounds, edgeRatio, 1)
  return {
    metal1: metal(0.9, 0.6),
    metal2: metal(0.785, 0.95),
    metal3: metal(0.67, 1),
    metalEdge: edge(0.46, Math.min(accent.c, 0.15) * 0.75, accent.h),
    metalLip: metal(0.35, 0.6),
    metalInk,
    metalHi: 'rgb(255 255 255 / 0.65)',
    metalLetter: `0 1px 0 ${alpha(metal(0.94, 0.4), 0.45)}`,
    metalKnob: metal(0.785, 0.95),
    leather1: leather(raised.l + 0.09, 1.5),
    leather2: leather(raised.l + 0.025, 1.25),
    leatherEdge: edge(0.5, border.c * 1.4, border.h),
    leatherLip: leather(0.1, 0.6),
    leatherHi: alpha(tokens.text, 0.18),
    leatherCut: leather(0.16, 0.7),
    sunk1: leather(0.13, 0.7),
    sunk2: leather(0.19, 0.9),
    sunkInk: tokens.text,
    wax1: '#a33a29',
    wax2: '#7c2417',
    waxEdge: '#c9695a',
    waxLip: '#3d0f08',
    waxInk: '#fff1e2',
    hollow: leather(0.125, 0.6),
    hollowEdge: edge(0.49, border.c * 1.2, border.h),
    page1: leather(raised.l - 0.02, 1),
    page2: leather(raised.l - 0.05, 0.9),
    rule: toHex({ l: 0.57, c: Math.min(accent.c * 0.6, 0.08), h: accent.h }),
    hairline: alpha(tokens.muted, 0.18),
    quietLine: standOut(
      { l: 0.62, c: Math.min(accent.c * 0.8, 0.1), h: accent.h },
      grounds,
      edgeRatio,
      1,
    ),
    mark: metal(0.785, 0.95),
    cast: '#000000',
  }
}

/** In a light theme the metal is an enamel of the class colour, with white letters. */
function light(tokens: ThemeTokens): Materials {
  const [accent, raised, border] = [
    toLch(tokens.accent),
    toLch(tokens.raised),
    toLch(tokens.border),
  ]
  const grounds = [tokens.bg, tokens.surface, tokens.raised]
  const metal = (l: number, share: number) => toHex({ l, c: accent.c * share, h: accent.h })
  const leather = (l: number, share: number) => toHex({ l, c: raised.c * share, h: raised.h })
  const edge = (l: number, c: number) => standOut({ l, c, h: raised.h }, grounds, edgeRatio, -1)
  return {
    metal1: standOut({ ...accent, l: accent.l + 0.05 }, [tokens.onAccent], 4.6, -1),
    metal2: tokens.accent,
    metal3: metal(accent.l - 0.07, 1),
    metalEdge: metal(accent.l - 0.15, 0.9),
    metalLip: metal(accent.l - 0.2, 0.8),
    metalInk: tokens.onAccent,
    metalHi: 'rgb(255 255 255 / 0.4)',
    metalLetter: `0 -1px 0 ${alpha(metal(accent.l - 0.2, 0.8), 0.5)}`,
    metalKnob: tokens.onAccent,
    leather1: leather(raised.l - 0.03, 1.7),
    leather2: leather(raised.l - 0.085, 2.2),
    leatherEdge: edge(0.58, border.c * 1.6),
    leatherLip: leather(raised.l - 0.27, 2.6),
    leatherHi: 'rgb(255 255 255 / 0.75)',
    leatherCut: leather(raised.l - 0.27, 2.6),
    sunk1: leather(raised.l - 0.2, 2.6),
    sunk2: leather(raised.l - 0.14, 2.4),
    sunkInk: toHex({ l: 0.2, c: 0.03, h: raised.h }),
    wax1: '#a33a29',
    wax2: '#7c2417',
    waxEdge: '#5a170d',
    waxLip: '#3d0f08',
    waxInk: '#fff1e2',
    hollow: tokens.surface,
    hollowEdge: edge(0.57, border.c * 1.4),
    page1: toHex({ l: 0.998, c: 0.002, h: raised.h }),
    page2: tokens.surface,
    rule: edge(0.56, border.c * 2.4),
    hairline: alpha(toHex({ l: 0.42, c: 0.06, h: raised.h }), 0.24),
    quietLine: standOut({ ...accent, l: 0.58 }, grounds, edgeRatio, -1),
    mark: tokens.accent,
    cast: toHex({ l: 0.33, c: 0.06, h: raised.h }),
  }
}

/** Drawn by hand: the two base themes whole, and what a theme's own colours do not give. */
const drawn: Partial<Record<ClassThemeId, Partial<Materials>>> = {
  default: {
    metal1: '#f9d999',
    metal2: '#e6a94f',
    metal3: '#c98533',
    metalEdge: '#966124',
    metalLip: '#5a340f',
    metalInk: '#1d1006',
    metalHi: 'rgb(255 248 226 / 0.85)',
    metalLetter: '0 1px 0 rgb(255 240 205 / 0.45)',
    metalKnob: '#e6a94f',
    leather1: '#463222',
    leather2: '#32231a',
    leatherEdge: '#846848',
    leatherLip: '#0a0603',
    leatherHi: 'rgb(255 228 188 / 0.2)',
    leatherCut: '#140c07',
    sunk1: '#0d0805',
    sunk2: '#1d130b',
    hollow: '#0b0704',
    hollowEdge: '#84694c',
    page1: '#241a12',
    page2: '#1d150f',
    rule: '#94703f',
    hairline: 'rgb(214 180 134 / 0.17)',
    quietLine: '#a67b41',
    mark: '#e6a94f',
  },
  /** Crimson enamel, as the barbarian's: where the main action is red, wax is nearly black. */
  rogue: {
    metal1: '#cf3a58',
    metal2: '#b3213f',
    metal3: '#8c1430',
    metalEdge: '#d9576f',
    metalLip: '#4a0a1a',
    metalInk: '#ffffff',
    metalHi: 'rgb(255 205 212 / 0.5)',
    metalLetter: '0 -1px 0 rgb(74 10 26 / 0.5)',
    metalKnob: '#ff9aa9',
    mark: '#ff748b',
    wax1: '#451a15',
    wax2: '#2a0d0a',
    waxEdge: '#d9685a',
    waxLip: '#120504',
    waxInk: '#ffd9cf',
  },
  barbarian: {
    wax1: '#4a1b15',
    wax2: '#2d0e0a',
    waxEdge: '#1c0705',
    waxLip: '#120504',
    waxInk: '#ffe3da',
  },
  parchment: {
    metal1: '#fbe0a2',
    metal2: '#e9b154',
    metal3: '#cf8f38',
    metalEdge: '#7d4c18',
    metalLip: '#7a4b1a',
    metalInk: '#1d1006',
    metalHi: 'rgb(255 248 226 / 0.85)',
    metalLetter: '0 1px 0 rgb(255 240 205 / 0.45)',
    metalKnob: '#f6cd80',
    leather1: '#ecd9b8',
    leather2: '#dcc296',
    leatherEdge: '#8d6d43',
    leatherLip: '#a98755',
    leatherCut: '#a98755',
    sunk1: '#bd9c68',
    sunk2: '#cfb07c',
    sunkInk: '#1f1207',
    hollow: '#fffdf7',
    hollowEdge: '#8a6f4c',
    page1: '#fffefb',
    page2: '#fdf7ea',
    rule: '#8d6a35',
    hairline: 'rgb(110 78 38 / 0.24)',
    quietLine: '#96682a',
    mark: '#7d4c18',
    cast: '#50300c',
  },
}

export function materialsOf(
  id: ClassThemeId,
  theme: { scheme: ColorSchemeName; tokens: ThemeTokens },
): Materials {
  return { ...(theme.scheme === 'dark' ? dark : light)(theme.tokens), ...drawn[id] }
}
