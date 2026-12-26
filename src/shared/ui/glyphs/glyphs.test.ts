import { describe, expect, it } from 'vitest'
import { abilityGlyphs } from './abilities'
import { conditionGlyphs } from './conditions'
import { createGlyph } from './create-glyph'
import { glyphAuthors, glyphCredits } from './credits'
import { damageGlyphs } from './damage-types'
import { allDifferent, draw, drawings } from './drawn.testing'
import { resourceGlyphs } from './resources'
import { schoolGlyphs } from './spell-schools'

describe('the silhouettes of the game', () => {
  it.each([
    ['conditions', 15, conditionGlyphs],
    ['types of damage', 13, damageGlyphs],
    ['schools of magic', 8, schoolGlyphs],
    ['abilities', 6, abilityGlyphs],
    ['figures of the sheet', 8, resourceGlyphs],
  ])('%s: all %i drawn, credited and no two alike', (_, count, map) => {
    expect(Object.keys(map)).toHaveLength(count)
    expect(drawings(map).filter((name) => name.includes(':'))).toEqual([])
    expect(allDifferent(map)).toBe(true)
  })

  it('credits exactly the drawings there are, each to a named author', () => {
    const files = Object.keys(import.meta.glob('./drawings/*.ts')).map((file) => file.slice(11, -3))
    expect(Object.keys(glyphCredits).sort()).toEqual(files.sort())
    for (const { author, link } of Object.values(glyphCredits)) {
      expect(glyphAuthors[author].name).toBeTruthy()
      expect(link).toMatch(/^https:\/\/game-icons\.net\/1x1\/[\w-]+\/[\w-]+\.html$/)
    }
  })

  it('takes the props of a line icon and stays silent unless it is named', () => {
    const Glyph = createGlyph('dot', 'm0 0h9v9z')
    const drawn = draw(Glyph, { size: 20, className: 'mine', strokeWidth: 3 })
    expect(drawn).toContain('width="20" height="20" fill="currentColor"')
    expect(drawn).toContain('class="glyph glyph-dot mine"')
    expect(drawn).toContain('aria-hidden="true"')
    expect(drawn).not.toContain('stroke')
    expect(draw(Glyph, { 'aria-label': 'Dot' })).not.toContain('aria-hidden')
  })
})
