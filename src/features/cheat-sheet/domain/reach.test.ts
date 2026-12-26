import { describe, expect, it } from 'vitest'
import { sheetReach, type ReachFacts } from './reach'

const dm: ReachFacts = {
  reader: 'olga',
  signedOut: false,
  cut: false,
  marked: false,
  table: false,
  playerView: false,
  campaignId: 'puerta',
  role: 'dm',
  adminInside: false,
}
const reach = (change: Partial<ReachFacts>) => sheetReach({ ...dm, ...change })

describe('who has the cheat sheet', () => {
  it('is on every screen of the DM, with and without connection', () => {
    expect(reach({})).toBe('button')
    expect(reach({ cut: true })).toBe('button')
  })
  it('is never with a Player, in the Player view, on a table screen nor with an administrator', () => {
    for (const change of [
      { role: 'player' },
      { playerView: true },
      { table: true },
      { adminInside: true },
      { signedOut: true },
    ] as const) {
      expect(reach(change)).toBe('none')
      // Nor because the device has a mark and no signal.
      expect(reach({ ...change, cut: true, marked: true })).toBe('none')
    }
  })
  it('waits for the answer about an administrator before it shows', () => {
    expect(reach({ adminInside: null })).toBe('open')
  })
  it('outside a campaign, only without signal and where it was opened before', () => {
    const hub = { campaignId: null, role: null }
    expect(reach({ ...hub, cut: true, marked: true })).toBe('button')
    expect(reach({ ...hub, cut: true })).toBe('open')
    expect(reach({ ...hub, marked: true })).toBe('open')
  })
  it('keeps what is being read while the campaign or the session loads', () => {
    expect(reach({ role: null })).toBe('open')
    expect(reach({ role: null, cut: true, marked: true })).toBe('open')
    expect(reach({ reader: null, role: null })).toBe('open')
  })
})
