import { describe, expect, it } from 'vitest'
import { stripSays, tableLooks, tableMayLook } from './shared-view'
import { bruna, dmShows, liveRow, otherCampaignId } from './shows.fixture'
import { stripView } from './words'

const fights = ['/campaign/a/combat', '/campaign/a/combat/b', '/campaign/a/combat/b/table']
const others = ['/', '/campaign/a', '/campaign/a/party', '/campaign/a/tabletop', '/library/combat']

describe('a screen the table may be looking at', () => {
  it.each(fights)('%s: on a Player’s device what is for some waits', (path) => {
    expect(tableLooks(path)).toBe(true)
    expect(tableMayLook(path, false)).toBe(true)
    expect(tableMayLook(path, true)).toBe(false)
  })
  it.each(others)('is not %s', (path) => {
    expect(tableLooks(path)).toBe(false)
    expect(tableMayLook(path, false)).toBe(false)
  })
})

describe('what the DM’s strip says there', () => {
  const view = (...rows: unknown[]) => {
    const made = stripView(dmShows(rows))
    if (made.kind === 'none') throw new Error('nothing is shown')
    return made
  }
  const some = { for_all: false, people: [{ user_id: bruna, state: 'open' as const }] }
  const forAll = view(liveRow())
  const forSome = view(
    liveRow({ ...some, kind: 'note', content: { body: 'Corred.' }, picture: null }),
  )
  const both = view(liveRow(), liveRow({ ...some, id: otherCampaignId }))
  it.each(fights)('%s: the same for everybody, for some and for several', (path) => {
    expect(stripSays(path, forSome)).toEqual(stripSays(path, forAll))
    expect(stripSays(path, both)).toEqual(stripSays(path, forAll))
  })
  it.each(others)('%s: what it is', (path) => {
    for (const one of [forAll, forSome, both]) expect(stripSays(path, one)).toBe(one)
  })
})
