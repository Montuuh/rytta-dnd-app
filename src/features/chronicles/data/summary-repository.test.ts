import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/shared/lib/config', () => ({
  config: {
    VITE_DATA_MODE: 'supabase',
    VITE_SUPABASE_URL: 'https://example.test',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'key',
  },
}))
vi.mock('@/shared/api/supabase', () => ({ getSupabase: () => ({ rpc }) }))

import { closeSession } from './live-repository'
import { openPlace, writeSummary } from './summary-repository'

const campaign = '20000000-0000-4000-8000-000000000001'
const chapter = '75000000-0000-4000-8000-000000000001'
const draft = {
  episode: 3,
  title: ' La marea ',
  summary: 'Subió negra.\r\n',
  cover_id: null,
  played_on: null,
}
const close = { episode: 3, title: '', played_on: null, skip: [], summary: 'Subió negra.' }
/** The payload of the last call as it travels. */
const sent = () => JSON.parse(JSON.stringify(rpc.mock.lastCall![1].payload)) as object

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: null, error: { message: 'Stale revision' } })
})

describe('what a summary sends (RYT-258)', () => {
  it('leaves share out unless its box is on screen, since false always unshares', async () => {
    await expect(writeSummary(campaign, chapter, 2, draft)).rejects.toThrow('stale')
    expect(sent()).toEqual({ ...draft, title: 'La marea', summary: 'Subió negra.' })
    await writeSummary(campaign, chapter, 2, { ...draft, share: undefined }).catch(() => null)
    expect(sent()).not.toHaveProperty('share')
    await writeSummary(campaign, chapter, 2, { ...draft, share: false }).catch(() => null)
    expect(sent()).toHaveProperty('share', false)

    await closeSession(campaign, chapter, chapter, close).catch(() => null)
    expect(sent()).toEqual(close)
    await closeSession(campaign, chapter, chapter, { ...close, share: true }).catch(() => null)
    expect(sent()).toHaveProperty('share', true)
  })
  it('answers the refusals the editor acts on, and the shelf of an opened place', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Pen taken' } })
    await expect(writeSummary(campaign, chapter, null, draft)).rejects.toThrow('pen')
    const shelf = { places: ['album'], existing: false, steps: null }
    rpc.mockResolvedValue({ data: shelf, error: null })
    expect(await openPlace(campaign, 'album')).toEqual(shelf)
    expect(rpc).toHaveBeenLastCalledWith('open_chronicle_place', {
      target_campaign: campaign,
      place: 'album',
    })
  })
})
