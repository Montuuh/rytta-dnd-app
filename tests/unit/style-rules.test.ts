import { describe, expect, it } from 'vitest'
import { declarationsOf, styleFailures } from '../../scripts/lib/style-rules.mts'

// RYT-270: what scripts/check-style.mjs refuses, and what it lets through.
const why = (css: string, strict = true) =>
  styleFailures(`.a {\n  ${css}\n}\n`, strict).map((failure) => /\(([^()]*)\)$/.exec(failure)?.[1])

describe('the measures, in every stylesheet', () => {
  it('refuses a literal corner and lets a token, a circle and a corner that follows another pass', () => {
    expect(why('border-radius: 12px;', false)).toHaveLength(1)
    expect(why('border-radius: var(--r-2) 0.5rem 0 0;', false)).toHaveLength(1)
    expect(why('border-start-end-radius: 6px;', false)).toHaveLength(1)
    expect(why('border-radius: 40%;', false)).toHaveLength(1)
    expect(why('border-radius: 50% 12.5% 0 0;', false)).toHaveLength(1)
    for (const value of ['0', '50%', 'inherit', 'var(--r-3) var(--r-3) 0 0'])
      expect(why(`border-radius: ${value};`, false)).toEqual([])
    expect(why('border-radius: calc(var(--r-2) - 1px);', false)).toEqual([])
  })

  it('refuses a literal letter size, also inside font, and Georgia by its name', () => {
    expect(why('font-size: 0.875rem;', false)).toHaveLength(1)
    expect(why('font-size: clamp(1rem, 2vw, 2rem);', false)).toHaveLength(1)
    expect(why('font: 600 1rem/1.2 var(--font-title);', false)).toHaveLength(1)
    for (const value of ['3vw', '120%', 'min(1em, 18vw)', '2.4dvh'])
      expect(why(`font-size: ${value};`, false), value).toHaveLength(1)
    expect(why('font-family: Georgia, serif;', false)).toEqual(['use --font-title'])
    for (const value of [
      'var(--fs-15)',
      '1.2em',
      '44cqi',
      'inherit',
      'calc(var(--token-size) * 0.36)',
    ])
      expect(why(`font-size: ${value};`, false)).toEqual([])
    expect(why('font: 600 var(--fs-15)/1.25 var(--font-title);', false)).toEqual([])
  })
})

describe('the colours, where an area has the new materials', () => {
  it('refuses a colour, a height and the accent, and only there', () => {
    const css = 'color: #fff; background: rgb(0 0 0 / 0.4); box-shadow: 0 4px 9px var(--cast);'
    expect(why(css)).toHaveLength(3)
    expect(why(css, false)).toEqual([])
    expect(why('border-color: var(--app-accent);')).toHaveLength(1)
    expect(why('--tone: var(--app-accent);')).toHaveLength(1)
    expect(why('background: white;')).toHaveLength(1)
    expect(why('color: red;')).toHaveLength(1)
    expect(why('background: linear-gradient(gold, transparent);')).toHaveLength(1)
    expect(why('border: 1px solid DarkSlateGray;')).toHaveLength(1)
    // The same word where it is not a colour, and what is not a literal colour.
    for (const css of ['grid-area: gold;', 'animation: snow 2s;', 'color: var(--tan);'])
      expect(why(css), css).toEqual([])
    for (const value of ['transparent', 'currentColor', 'inherit', 'Highlight'])
      expect(why(`color: ${value};`), value).toEqual([])
  })

  it('lets a ring, a shade inside, a mix with a token, a mask and a token of the place pass', () => {
    expect(why('box-shadow: inset 3px 0 0 var(--mark), 0 0 0 2px var(--app-bg);')).toEqual([])
    expect(why('box-shadow: inset 0 2px 3px color-mix(in srgb, black 30%, transparent);')).toEqual(
      [],
    )
    expect(why('box-shadow: var(--leather-shadow), 0 0 0 1px var(--mark);')).toEqual([])
    expect(why('background: color-mix(in srgb, var(--mark) 80%, white);')).toEqual([])
    expect(why('mask-image: linear-gradient(#000, transparent);')).toEqual([])
    expect(why('--wood-ink: #f8eedb;')).toEqual([])
  })
})

describe('the exception', () => {
  it('is a reason on the declaration or on the line over it, and reaches no further', () => {
    expect(why('font-size: 20px; /* style-ok: in px, as its box */', false)).toEqual([])
    expect(why('/* style-ok: in px, as its box */\n  font-size: 20px;', false)).toEqual([])
    expect(
      why('font-size: 20px; /* style-ok: in px, as its box */\n  border-radius: 3px;', false),
    ).toHaveLength(1)
    expect(why('font-size: 20px; /* style-ok: */', false)).toHaveLength(1)
    expect(why('font-size: 20px; /* a comment */', false)).toHaveLength(1)
  })

  it('reads values in several lines, strings and nested rules', () => {
    const css = `.a {
  background: url("data:image/svg+xml;x:#fff;");
  &:hover {
    box-shadow:
      inset 0 1px 0 var(--metal-hi),
      0 6px 12px red;
  }
}`
    expect(declarationsOf(css).map(({ prop, line }) => [prop, line])).toEqual([
      ['background', 2],
      ['box-shadow', 4],
    ])
    // A colour with a name, and a height.
    expect(styleFailures(css, true)).toHaveLength(2)
  })
})
