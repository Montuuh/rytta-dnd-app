import { describe, expect, it } from 'vitest'
import { expiryDate, initialOf, joinAddress, tableDisplayPath } from './invite-display'

describe('invite display helpers', () => {
  it('names the table display route of a campaign', () => {
    expect(tableDisplayPath('c1')).toBe('/campaign/c1/invite-table')
  })

  it('shows the join address without the scheme, under the deploy base', () => {
    expect(joinAddress('https://rytta.app', '/')).toBe('rytta.app/unirse')
    expect(joinAddress('http://127.0.0.1:4214', '/rytta-dnd-app/')).toBe(
      '127.0.0.1:4214/rytta-dnd-app/unirse',
    )
  })

  it('writes the expiry as day and month in the reader’s language', () => {
    const at = '2026-12-27T12:00:00Z'
    expect(expiryDate(at, 'es')).toBe('27 de diciembre')
    expect(expiryDate(at, 'en')).toBe('December 27')
  })

  it('takes the first letter of a name, accents and all', () => {
    expect(initialOf('lucía')).toBe('L')
    expect(initialOf(' Íñigo')).toBe('Í')
    expect(initialOf('')).toBe('?')
  })
})
