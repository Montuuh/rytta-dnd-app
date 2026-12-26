import { describe, expect, it } from 'vitest'
import { placeKeys, places } from '../content/names'
import { createNameDraw } from './draw'

/** A small repeatable generator, so a failure can be read again. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

describe('RYT-268 six names with a trade', () => {
  it.each(placeKeys)('%s gives six, eight times, without repeating anybody', (place) => {
    const draw = createNameDraw(seeded(7))
    const seen = Array.from({ length: 8 }, () => draw(place)).flat()
    expect(seen).toHaveLength(48)
    expect(new Set(seen.map((person) => person.name.es)).size).toBe(48)
    // The pile ended: it is made again.
    expect(draw(place)).toHaveLength(6)
  })

  it('agrees the trade with the person and repeats none inside the six', () => {
    const draw = createNameDraw(seeded(11))
    for (const place of placeKeys)
      for (let time = 0; time < 8; time += 1) {
        const six = draw(place)
        expect(new Set(six.map((person) => person.trade.en)).size).toBe(6)
        for (const { name, trade } of six) {
          const { g } = places[place].people.find((person) => person.name === name)!
          const source = places[place].trades.find((item) => item.en === trade.en)!
          expect(trade.es).toBe(source.es[g])
        }
      }
  })

  it('skips who is on the paper, in either language and whatever the accents', () => {
    const draw = createNameDraw(seeded(3))
    const paper = 'MARGA, patrona de barca.\nteo the lame lies\nFermin'
    const names = Array.from({ length: 24 }, () => draw('port', paper)).flat()
    for (const written of ['Marga', 'Teo el Cojo', 'Fermín'])
      expect(names.map((person) => person.name.es)).not.toContain(written)
  })

  it('does not take a longer word for a name', () => {
    const draw = createNameDraw(seeded(5))
    const names = Array.from({ length: 8 }, () => draw('port', 'Margarita vende pan')).flat()
    expect(names.map((person) => person.name.es)).toContain('Marga')
  })

  it('completes the six when the pile ends in the middle', () => {
    const draw = createNameDraw(seeded(9))
    for (let time = 0; time < 40; time += 1) {
      const six = draw('elves', 'Ilavel')
      expect(new Set(six.map((person) => person.name.es)).size).toBe(6)
    }
  })

  it('gives fewer, and ends, when the paper names nearly everybody', () => {
    const draw = createNameDraw(seeded(2))
    const paper = places.court.people.slice(2).map((person) => person.name.es)
    expect(draw('court', paper.join('\n'))).toHaveLength(2)
    expect(draw('court', places.court.people.map((person) => person.name.en).join('\n'))).toEqual(
      [],
    )
  })

  it('keeps one pile per place', () => {
    const draw = createNameDraw(seeded(4))
    const port = [draw('port'), draw('land'), draw('port')]
    expect(new Set([...port[0]!, ...port[2]!].map((person) => person.name.es)).size).toBe(12)
  })
})
