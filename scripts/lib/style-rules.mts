/**
 * RYT-270 (ADR 083): the rules of scripts/check-style.mjs, on the text of one stylesheet.
 *
 * Everywhere a corner, a letter size and the face of a title are tokens. Where an area has taken the new
 * materials (`strict`), so are its colours and shadows, and the theme's plain colour is only for the
 * materials themselves. `/* style-ok: reason *\/` on the declaration, or on the line over it, is the exception.
 */
export type Declaration = { prop: string; value: string; line: number; ok: boolean }

/** The declarations of a stylesheet, with their line and whether a comment excuses them. */
export function declarationsOf(css: string): Declaration[] {
  const lineAt = (index: number) => css.slice(0, index).split('\n').length
  const excused = new Set<number>()
  const blank = (text: string) => text.replace(/[^\n]/g, ' ')
  const plain = css
    .replace(/\/\*[\s\S]*?\*\//g, (comment, index: number) => {
      if (/style-ok: *[^\s*]/.test(comment)) {
        const last = lineAt(index + comment.length)
        for (let line = lineAt(index); line <= last; line += 1) excused.add(line)
        // Alone on its line, it speaks of the next one.
        if (!css.slice(css.lastIndexOf('\n', index) + 1, index).trim()) excused.add(last + 1)
      }
      return blank(comment)
    })
    .replace(/"[^"\n]*"|'[^'\n]*'/g, (text) => `'${blank(text.slice(1, -1))}'`)
  const found: Declaration[] = []
  for (const match of plain.matchAll(/(?<=^|[;{}])(\s*)([\w-]+)\s*:([^;{}]+)(?=[;}])/g)) {
    const from = match.index + match[1]!.length
    const [first, last] = [lineAt(from), lineAt(match.index + match[0].trimEnd().length)]
    let ok = false
    for (let line = first; line <= last; line += 1) ok ||= excused.has(line)
    found.push({ prop: match[2]!, value: match[3]!.trim().replace(/\s+/g, ' '), line: first, ok })
  }
  return found
}

const length = /(?<![\w.-])-?(?!0(?:px|rem)\b)\d*\.?\d+(?:px|rem|pt)\b/
/** A size that follows the window, or a share of the text around it. */
const fluid = /(?<![\w.-])\d*\.?\d+(?:%|[sld]?v(?:w|h|i|b|min|max))/
const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.]/i
/** Every colour with a name. White and black have a rule of their own below. */
const named = new RegExp(
  `(?<![\\w-])(?:${
    'aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|blanchedalmond|blue|blueviolet|brown|burlywood|' +
    'cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|(?:dark|light)?goldenrod|' +
    'dark(?:blue|cyan|gr[ae]y|green|khaki|magenta|olivegreen|orange|orchid|red|salmon|seagreen|slateblue|slategr[ae]y|turquoise|violet)|' +
    'deeppink|deepskyblue|dimgr[ae]y|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|' +
    'gold|gr[ae]y|green|greenyellow|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|' +
    'lemonchiffon|light(?:blue|coral|cyan|goldenrodyellow|gr[ae]y|green|pink|salmon|seagreen|skyblue|slategr[ae]y|steelblue|yellow)|' +
    'lime|limegreen|linen|magenta|maroon|medium(?:aquamarine|blue|orchid|purple|seagreen|slateblue|springgreen|turquoise|violetred)|' +
    'midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|' +
    'pale(?:goldenrod|green|turquoise|violetred)|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|' +
    'rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategr[ae]y|snow|' +
    'springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|whitesmoke|yellow|yellowgreen'
  })(?![\\w-])`,
  'i',
)
/** Where a word can only be a colour: elsewhere "gold" is the name of an area or of an animation. */
const coloured = /color|background|border|outline|shadow|fill|stroke|decoration|filter|column-rule/

/** White and black are colours by themselves; mixed into a token they are its light and its shade. */
const isColour = (value: string) =>
  literal.test(value) ||
  /\b(?:white|black)\b/i.test(
    value.replace(/color-mix\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, ''),
  )

/** The layers of a shadow, split at the commas that are not inside a function. */
const layers = (value: string) => value.split(/,(?![^(]*\))/).map((layer) => layer.trim())

/** A blurred layer outside is a height, and heights are tokens; a ring, a line or a shade inside is not. */
const blurred = (layer: string) => {
  if (/\binset\b/.test(layer)) return false
  const lengths = layer
    .replace(/\w+(?:-\w+)*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '')
    .match(/(?<![\w-])-?\d*\.?\d+(?:px|rem|em)?(?![\w%])/g)
  return parseFloat(lengths?.[2] ?? '0') > 0
}

export function styleFailures(css: string, strict: boolean): string[] {
  const failures: string[] = []
  for (const { prop, value, line, ok } of declarationsOf(css)) {
    if (ok) continue
    const refuse = (why: string) => failures.push(`${line}: ${prop}: ${value} (${why})`)
    if (/^border(-\w+)*-radius$/.test(prop)) {
      // A corner inside another one follows it: calc(var(--r-2) - 1px).
      if (length.test(value.replace(/calc\(var\(--r-\w+\) - [\d.]+px\)/g, '')))
        refuse('use --r-1, --r-2, --r-3 or --r-round')
      // A half of each side is a circle; any other part of it is a corner of its own.
      else if (/(?<![\d.])(?!50%|0%|100%)\d*\.?\d+%/.test(value)) refuse('use a token or 50%')
    }
    if (prop === 'font-size' || prop === 'font') {
      // `em` and `cqi` pass: a mark follows the text it stands in, and an initial its disc.
      if (length.test(value) || (prop === 'font-size' && fluid.test(value)))
        refuse('use a --fs- size')
    }
    if ((prop === 'font-family' || prop === 'font') && /Georgia/.test(value))
      refuse('use --font-title')
    if (!strict) continue
    if (/var\(--app-accent\)/.test(value)) refuse('ink is --app-text, a mark is --mark')
    // A custom property is a token of its own place; in a mask black is not a colour.
    if (prop.startsWith('--') || /mask/.test(prop)) continue
    if (isColour(value) || (coloured.test(prop) && named.test(value)))
      refuse('use a token for the colour')
    if (prop === 'box-shadow' && layers(value).some(blurred))
      refuse('use a material or --lift-1, --lift-2, --lift-3')
  }
  return failures
}
