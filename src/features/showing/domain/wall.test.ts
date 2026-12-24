import { describe, expect, it } from 'vitest'
import { bruna, ilse, shownItems, shownRow, tomas } from './shows.fixture'
import { dayHere, shownTo, wallGroups } from './wall'

// Built from local parts, so the days are the same wherever the tests run.
const moment = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString()
const id = (n: number) => `0f5e3f0e-4a57-4b0a-9a4e-0000000000${n}`
const faro = { number: 9, title: 'El faro sin luz' }

describe('"Mostrado"', () => {
  it('today, then by episode, else by day, newest first', () => {
    const items = shownItems(
      shownRow({ id: id(41), shown_at: moment(16, 22), episode: faro }),
      shownRow({ id: id(42), shown_at: moment(23, 21), episode: faro }),
      shownRow({ id: id(43), shown_at: moment(10, 21) }),
      shownRow({ id: id(44), shown_at: moment(23, 20) }),
      shownRow({ id: id(45), shown_at: moment(17, 1), episode: faro }),
      shownRow({ id: id(46), shown_at: moment(10, 22) }),
    )
    const groups = wallGroups(items, dayHere(new Date(2026, 11, 23, 23)))
    expect(groups.map(({ kind, items: list }) => [kind, list.map((item) => item.id)])).toEqual([
      ['today', [id(42), id(44)]],
      // One night of play, past midnight.
      ['episode', [id(45), id(41)]],
      ['day', [id(46), id(43)]],
    ])
    expect(groups[1]).toMatchObject({ episode: faro })
    expect(groups[2]).toMatchObject({ day: '2026-12-10' })
    expect(wallGroups([], '2026-12-23')).toEqual([])
  })

  it('in the Player view, only what that Player has, without the DM’s words', () => {
    const people = [
      { user_id: bruna, name: 'Bruna' },
      { user_id: ilse, name: 'Ilse' },
    ]
    const items = shownItems(
      shownRow({ id: id(51), for_all: false, label: 'La trampa', people }),
      shownRow({ id: id(52), keep: false, people }),
      shownRow({ id: id(53), for_all: false, people: [people[0]!] }),
    )
    const [mine, ...rest] = shownTo(items, ilse)
    expect(rest).toEqual([])
    expect(mine).toMatchObject({ id: id(51), label: '', people: [], others: ['Bruna'], more: 0 })
    expect(shownTo(items, tomas)).toEqual([])
  })

  it('counts whoever has no name, so it never says "solo a ti" when it is not', () => {
    const people = [
      { user_id: ilse, name: 'Ilse' },
      { user_id: tomas, name: null },
    ]
    const [two] = shownTo(shownItems(shownRow({ id: id(54), for_all: false, people })), ilse)
    expect(two).toMatchObject({ others: [], more: 1 })
    const [three] = shownTo(
      shownItems(
        shownRow({
          id: id(55),
          for_all: false,
          people: [...people, { user_id: bruna, name: 'Bruna' }],
        }),
      ),
      ilse,
    )
    expect(three).toMatchObject({ others: ['Bruna'], more: 1 })
  })
})
