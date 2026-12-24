import { describe, expect, it } from 'vitest'
import { chroniclesQuery, chroniclesScope } from '@/features/chronicles'
import { shelfKey } from './api'
import { changedCampaigns } from './domain/place'
import type { MyShow } from './domain/shows'

// RYT-266: something kept puts the Album on the shelf of Crónicas. `showing` cannot import that feature,
// so it writes its key; if they part, the shelf would stay as it was until the next reading.
describe('what is shown renews the shelf of its campaign', () => {
  it('with the very key Crónicas reads it under', () => {
    expect(shelfKey('ilse', 'sal')).toEqual(chroniclesScope('ilse', 'sal'))
    expect(chroniclesQuery('ilse', 'sal').queryKey).toEqual(shelfKey('ilse', 'sal'))
  })
  it('when something came or went, and not when it was opened or closed', () => {
    const show = (id: string, campaign_id: string, closed = false) =>
      ({ id, campaign_id, closed }) as MyShow
    const [a, b] = [show('a', 'sal'), show('b', 'keep')]
    expect(changedCampaigns([], [a])).toEqual(['sal'])
    expect(changedCampaigns([a, b], [a])).toEqual(['keep'])
    expect(changedCampaigns([a], [b])).toEqual(['sal', 'keep'])
    expect(changedCampaigns([a, b], [show('a', 'sal', true), b])).toEqual([])
  })
})
