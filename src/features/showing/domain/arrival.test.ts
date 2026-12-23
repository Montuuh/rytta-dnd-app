import { describe, expect, it } from 'vitest'
import { arrival, type ArrivalFacts } from './arrival'
import { nextShow, placeOf } from './place'
import { campaignId, myRow, myShows, otherCampaignId } from './shows.fixture'

const quiet: ArrivalFacts = {
  busy: false,
  ownTurn: false,
  passing: false,
  elsewhere: false,
  showing: false,
  lined: false,
}
const at = (change: Partial<ArrivalFacts>) => arrival({ ...quiet, ...change })

describe('how something arrives', () => {
  it('a field in use or anything open: a line', () => expect(at({ busy: true })).toBe('line'))
  it('their turn: a line', () => expect(at({ ownTurn: true })).toBe('line'))
  it('dice or a finger on the screen: waits', () => expect(at({ passing: true })).toBe('wait'))
  it('something shown is open: swaps, although its own dialog counts as busy', () => {
    expect(at({ showing: true })).toBe('swap')
    expect(at({ showing: true, busy: true, passing: true, ownTurn: true })).toBe('swap')
  })
  it('the line of a former one is there: that line', () => expect(at({ lined: true })).toBe('line'))
  it('nothing of that: opens', () => expect(at({})).toBe('open'))
  it('another campaign: a line, also over something shown', () => {
    expect(at({ elsewhere: true })).toBe('line')
    expect(at({ elsewhere: true, showing: true, busy: true })).toBe('line')
    expect(at({ elsewhere: true, passing: true })).toBe('line')
  })
  it('in use and passing at once: a line, it does not wait', () =>
    expect(at({ busy: true, passing: true })).toBe('line'))
})

describe('where the Player is', () => {
  it.each([
    [`/campaign/${campaignId}/party`, { campaign: campaignId }],
    [`/campaign/${campaignId}`, { campaign: campaignId }],
    [`/campaign/${campaignId}/tabletop/scene`, { campaign: campaignId }],
    [`/campaign/${campaignId}/combat/fight`, { campaign: campaignId }],
    ['/', 'hub'],
    ['/library/pack', 'away'],
    ['/admin', 'away'],
    ['/unirse/ABC', 'away'],
    ['/privacy', 'away'],
    [`/campaign/${campaignId}/combat/fight/table`, 'shared'],
    [`/campaign/${campaignId}/tabletop-table`, 'shared'],
    [`/campaign/${campaignId}/invite-table`, 'shared'],
  ])('%s', (path, place) => expect(placeOf(path)).toEqual(place))
})

describe('which one', () => {
  const older = myRow({ id: otherCampaignId, shown_at: '2026-12-23T21:39:00+01:00' })
  const newer = myRow()
  const here = { campaign: campaignId }
  const none = new Set<string>()
  it('the newest, whatever order and zone they come in', () => {
    expect(nextShow(myShows(older, newer), none, here)?.show.id).toBe(newer.id)
    expect(nextShow(myShows(newer, older), none, here)?.show.id).toBe(newer.id)
  })
  it('not one closed here, nor on another device', () => {
    expect(nextShow(myShows(older, newer), new Set([newer.id]), here)?.show.id).toBe(older.id)
    expect(nextShow(myShows({ ...newer, closed: true }), none, here)).toBeNull()
    expect(nextShow([], none, here)).toBeNull()
  })
  it('one opened and not closed opens again after a reload', () => {
    expect(nextShow(myShows({ ...newer, opened: true }), none, here)).not.toBeNull()
  })
  it('says when it is from another campaign; from the hub it is not', () => {
    const other = myShows({ ...newer, campaign_id: otherCampaignId })
    expect(nextShow(other, none, here)?.elsewhere).toBe(true)
    expect(nextShow(other, none, 'away')?.elsewhere).toBe(true)
    expect(nextShow(other, none, 'hub')?.elsewhere).toBe(false)
    expect(nextShow(myShows(newer), none, here)?.elsewhere).toBe(false)
  })
  it('nothing on a screen the whole table looks at', () =>
    expect(nextShow(myShows(newer), none, 'shared')).toBeNull())
})
