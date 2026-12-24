import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { combatStateQuery, encountersQuery } from '@/features/combat'
import { fightOn } from './fight-on'

const [user, campaign] = ['koka', 'puerta']
function withState(status: string, id: string | null = null) {
  const cache = new QueryClient()
  cache.setQueryData(combatStateQuery(user, campaign, id).queryKey, {
    encounter: { status },
  } as never)
  return cache
}

describe('whether a fight is being played', () => {
  it('is known from the fight on screen or from the list, and asks for nothing', () => {
    expect(fightOn(new QueryClient(), user, campaign)).toBe(false)
    expect(fightOn(withState('active'), user, campaign)).toBe(true)
    expect(fightOn(withState('active', 'muelle'), user, campaign)).toBe(true)
    const listed = new QueryClient()
    listed.setQueryData(encountersQuery(user, campaign).queryKey, [{ status: 'active' }] as never)
    expect(fightOn(listed, user, campaign)).toBe(true)
  })
  it('is not one that waits for its initiative, has ended or is of another campaign', () => {
    for (const status of ['initiative', 'completed'])
      expect(fightOn(withState(status), user, campaign)).toBe(false)
    expect(fightOn(withState('active'), user, 'faro')).toBe(false)
  })
})
