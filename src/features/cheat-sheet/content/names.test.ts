import { describe, expect, it } from 'vitest'
import { searchKey } from '@/shared/lib/text-search'
import { placeKeys, places } from './names'

describe('RYT-268 names for improvising', () => {
  it.each(placeKeys)('%s has people and trades for eight draws', (key) => {
    const { people, trades } = places[key]
    expect(people.length).toBeGreaterThanOrEqual(48)
    expect(trades.length).toBeGreaterThanOrEqual(24)
    for (const g of ['m', 'f']) expect(people.filter((person) => person.g === g)).toHaveLength(24)
    for (const language of ['es', 'en'] as const) {
      const names = people.map((person) => person.name[language])
      for (const name of names) expect(name).toMatch(/^\p{Lu}[\p{L}' -]+$/u)
      expect(new Set(names.map((name) => searchKey(name))).size).toBe(names.length)
    }
    const said = [
      trades.map((trade) => trade.es.m),
      trades.map((trade) => trade.es.f),
      trades.map((trade) => trade.en),
    ]
    for (const list of said) {
      expect(new Set(list).size).toBe(trades.length)
      // They are read after a comma: "Marga, patrona de barca".
      for (const trade of list) expect(trade).toMatch(/^\p{Ll}[^.,]+$/u)
    }
  })

  it('repeats nobody between places, so a name on the paper is one person', () => {
    const everyone = placeKeys.flatMap((key) => places[key].people)
    for (const language of ['es', 'en'] as const) {
      const first = everyone.map(
        (person) => searchKey(person.name[language].replace(/^(Old|Little) /, '')).split(' ')[0],
      )
      expect(first.filter((name, at) => first.indexOf(name) !== at)).toEqual([])
    }
  })

  it('agrees the nicknames with the person', () => {
    for (const key of placeKeys)
      for (const { name, g } of places[key].people) {
        const article = / (el|la) /.exec(name.es)?.[1]
        if (article) expect(article, name.es).toBe(g === 'f' ? 'la' : 'el')
      }
  })

  it('leaves out the names the app already uses for its examples', () => {
    const used = ['koka', 'bruna', 'sael', 'ilse', 'tomas']
    for (const key of placeKeys)
      for (const { name } of places[key].people)
        expect(used).not.toContain(searchKey(name.es).split(' ')[0])
  })

  it('keeps the people of the design in the port', () => {
    const port = places.port.people.map((person) => person.name.es)
    for (const name of [
      'Marga',
      'Teo el Cojo',
      'Lucio Brea',
      'Inés la Zurda',
      'Fermín',
      'Delia Marea',
    ])
      expect(port).toContain(name)
  })
})
