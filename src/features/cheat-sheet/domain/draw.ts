import { searchKey } from '@/shared/lib/text-search'
import type { Both } from '../content/lines'
import { places, type Gender, type PlaceKey } from '../content/names'

export type DrawnPerson = { name: Both; trade: Both; g: Gender }

const SIX = 6

const shuffled = <Item>(items: readonly Item[], random: () => number): Item[] => {
  const pile = [...items]
  for (let last = pile.length - 1; last > 0; last -= 1) {
    const pick = Math.floor(random() * (last + 1))
    ;[pile[last], pile[pick]] = [pile[pick]!, pile[last]!]
  }
  return pile
}

/** Who is not on the paper, whatever the language and the accents they were written with. */
export function notOn(paper: string) {
  const written = ` ${searchKey(paper)} `
  return ({ es, en }: Both) => ![es, en].some((name) => written.includes(` ${searchKey(name)} `))
}

/**
 * Six people with a trade, from one shuffled pile per place: nobody comes back until the pile ends.
 * `paper` is what the DM has written; whoever is on it, in either language, is skipped. Only when
 * the paper names nearly everybody are there fewer than six.
 */
export function createNameDraw(random: () => number = Math.random) {
  const piles = new Map<PlaceKey, number[]>()

  return (place: PlaceKey, paper = ''): DrawnPerson[] => {
    const { people, trades } = places[place]
    const unwritten = notOn(paper)
    const free = (index: number) => unwritten(people[index]!.name)
    const drawn: number[] = []
    const takeFrom = (pile: number[]) => {
      while (drawn.length < SIX && pile.length > 0) {
        const index = pile.pop()!
        if (free(index) && !drawn.includes(index)) drawn.push(index)
      }
      piles.set(place, pile)
    }
    takeFrom(piles.get(place) ?? [])
    if (drawn.length < SIX) takeFrom(shuffled([...people.keys()], random))

    const theirs = shuffled(trades, random)
    return drawn.map((index, position) => {
      const { name, g } = people[index]!
      const trade = theirs[position]!
      return { name, trade: { es: trade.es[g], en: trade.en }, g }
    })
  }
}
