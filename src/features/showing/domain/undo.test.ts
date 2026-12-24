import { describe, expect, it } from 'vitest'
import { bruna, dmShows, ilse, liveRow, showId, tomas } from './shows.fixture'
import { undoOf } from './undo'

const other = '0f5e3f0e-4a57-4b0a-9a4e-000000000022'
const liveOf = (...rows: unknown[]) => dmShows(rows).live

describe('undoing a stop', () => {
  it('shows it again to the same people', () => {
    const [some] = liveOf(liveRow({ for_all: false, keep: false }))
    expect(undoOf(some!, [some!])).toEqual({ showId, people: [bruna, ilse], keep: false })
    const [all] = liveOf(liveRow())
    expect(undoOf(all!, [all!])).toEqual({ showId, people: null, keep: true })
  })
  it('has no way back when nobody had it any more', () => {
    const [left] = liveOf(liveRow({ for_all: false, people: [] }))
    expect(undoOf(left!, [left!])).toBeNull()
  })
  it('never brings what was for everybody over what somebody is being shown apart', () => {
    const live = liveOf(
      liveRow(),
      liveRow({ id: other, for_all: false, people: [{ user_id: tomas, state: 'open' }] }),
    )
    expect(undoOf(live[0]!, live)).toBeNull()
    // The note of one has its own way back.
    expect(undoOf(live[1]!, live)).toMatchObject({ showId: other, people: [tomas] })
    // One that nobody has any more is in nobody's way.
    expect(undoOf(live[0]!, [live[0]!, { ...live[1]!, people: [] }])).not.toBeNull()
  })
})
