import { describe, expect, it } from 'vitest'
import type { GlossaryCategory, GlossaryEntry } from '../domain/catalog'
import { categoriesOf, needsLetters } from './tabs'

const entry = (
  id: string,
  category: GlossaryCategory,
  source: GlossaryEntry['source'] = 'srd',
): GlossaryEntry => ({
  id,
  category,
  source,
  edition: source === 'homebrew' ? 'homebrew' : '2024',
  name: id,
  otherName: null,
  aliases: [],
  otherAliases: [],
  autolink: true,
})

describe('categoriesOf', () => {
  it('counts each category in the order of the tabs and leaves the empty ones out', () => {
    const listed = [
      entry('spell.light', 'spell'),
      entry('skill.arcana', 'skill'),
      entry('condition.prone', 'condition'),
      entry('rule.cover', 'rule'),
    ]
    expect(categoriesOf(listed, false).map(({ key, count }) => [key, count])).toEqual([
      ['condition', 1],
      ['rule', 2],
      ['spell', 1],
    ])
  })

  it('names the known entries first and fills in with others when the campaign lacks them', () => {
    const listed = [
      entry('condition.blinded', 'condition'),
      entry('condition.charmed', 'condition'),
      entry('condition.grappled', 'condition'),
      entry('condition.poisoned', 'condition'),
    ]
    expect(categoriesOf(listed, false)[0]!.examples).toEqual([
      'condition.grappled',
      'condition.poisoned',
      'condition.blinded',
    ])
  })

  it('offers an empty homebrew category only to whoever may write in it', () => {
    const listed = [entry('spell.light', 'spell')]
    expect(categoriesOf(listed, false).map(({ key }) => key)).toEqual(['spell'])
    expect(categoriesOf(listed, true).at(-1)).toEqual({ key: 'homebrew', count: 0, examples: [] })
  })

  it('counts a homebrew entry under its own category and under homebrew', () => {
    const listed = [
      entry('homebrew.1', 'rule', 'homebrew'),
      entry('homebrew.2', 'lore', 'homebrew'),
    ]
    expect(categoriesOf(listed, false).map(({ key, count }) => [key, count])).toEqual([
      ['rule', 1],
      ['homebrew', 2],
    ])
  })
})

describe('needsLetters', () => {
  it('starts at forty entries', () => {
    expect(needsLetters(39)).toBe(false)
    expect(needsLetters(40)).toBe(true)
  })
})
