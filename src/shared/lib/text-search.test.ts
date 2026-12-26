import { describe, expect, it } from 'vitest'
import {
  distanceAtMostOne,
  scoreText,
  sharesWord,
  textKey,
  textMentions,
  textQuery,
  textTiers,
} from './text-search'

const score = (query: string, name: string, weight?: number) =>
  scoreText(textQuery(query), textKey(name), weight)

describe('text search: how well a name answers what was typed', () => {
  it('ranks exact, start, word start, every word, contained and mistyped in that order', () => {
    const scores = [
      score('bola de fuego', 'Bola de fuego'),
      score('bola de fuego', 'Bola de fuego de explosión retardada'),
      score('fuego', 'Bola de fuego'),
      score('fuego bola', 'Bola de fuego'),
      score('uego', 'Bola de fuego'),
      score('fugeo', 'Bola de fuego'),
      score('hielo', 'Bola de fuego'),
    ]
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(new Set(scores).size).toBe(scores.length)
    expect(scores[0]).toBe(textTiers.exact)
    expect(scores.at(-1)).toBe(0)
  })

  it('folds accents, case and punctuation, composed or not', () => {
    expect(score('AGARRÁDO', 'Agarrado')).toBe(textTiers.exact)
    expect(score('explosion', 'Explosio\u0301n')).toBe(textTiers.exact)
    expect(score('tirada de salvacion', 'Tirada-de salvación')).toBe(textTiers.exact)
  })

  it('matches every word on its own, in any order, without needing the small words', () => {
    expect(score('bola fuego', 'Bola de fuego')).toBeGreaterThan(textTiers.contains)
    expect(score('la bola de fuego', 'Bola de fuego')).toBeGreaterThan(textTiers.contains)
    expect(score('wall fire', 'Wall of Fire')).toBeGreaterThan(textTiers.contains)
    expect(score('bola hielo', 'Bola de fuego')).toBe(0)
  })

  it('forgives one mistake per word, below any name written as typed', () => {
    for (const typed of ['bola de fugo', 'bola de fuegoo', 'agarado'])
      expect(score(typed, typed === 'agarado' ? 'Agarrado' : 'Bola de fuego')).toBeGreaterThan(20)
    expect(score('bola de fugo', 'Bola de fuego')).toBeLessThan(textTiers.contains)
    expect(score('fire ball', 'Fireball')).toBeGreaterThan(20)
    expect(score('bola de fgo', 'Bola de fuego')).toBe(0)
  })

  it('does not guess from a short word alone', () => {
    expect(score('fugo', 'Fuego')).toBe(0)
    expect(score('dagq', 'Daga')).toBe(0)
  })

  it('prefers the closest name inside a tier', () => {
    expect(score('bola fuego', 'Bola de fuego')).toBeGreaterThan(
      score('bola fuego', 'Bola de fuego de explosión retardada'),
    )
  })

  it('says whether a longer text mentions the query', () => {
    const text = textKey('Las tiradas de ataque contra ti tienen desventaja.').key
    expect(textMentions(textQuery('contra ti'), text)).toBe(true)
    expect(textMentions(textQuery('desventaja ataque'), text)).toBe(true)
    expect(textMentions(textQuery('ventaja ataque'), text)).toBe(false)
    expect(textMentions(textQuery('ti'), text)).toBe(false)
  })

  it('shares a meaningful word, never an article or a short one', () => {
    expect(sharesWord(textQuery('bola de fuego'), textKey('Muro de fuego'))).toBe(true)
    expect(sharesWord(textQuery('bola de fuego'), textKey('Vara de mando'))).toBe(false)
    expect(sharesWord(textQuery('fuego'), textKey('Muro de fuego'))).toBe(false)
  })

  it('compares two words by one edit', () => {
    expect(distanceAtMostOne('fuego', 'fuego')).toBe(true)
    expect(distanceAtMostOne('fuego', 'fugeo')).toBe(true)
    expect(distanceAtMostOne('fuego', 'fueg')).toBe(true)
    expect(distanceAtMostOne('fuego', 'juegos')).toBe(false)
  })
})
