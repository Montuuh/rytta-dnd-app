import { describe, expect, it } from 'vitest'
import { joinLink, joinRoute } from './join-link'

describe('table link', () => {
  it('joins origin, deploy base and the Spanish path', () => {
    expect(joinLink('K7M2QX', 'https://rytta.app', '/')).toBe('https://rytta.app/unirse/K7M2QX')
    expect(joinLink('k7m 2qx', 'http://localhost:4173', '/rytta-dnd-app/')).toBe(
      'http://localhost:4173/rytta-dnd-app/unirse/K7M2QX',
    )
    expect(joinLink('K7M2QX', 'http://localhost:4173', '/rytta-dnd-app')).toBe(
      'http://localhost:4173/rytta-dnd-app/unirse/K7M2QX',
    )
  })

  it('names the in-app route of a code', () => {
    expect(joinRoute('k7m-2qx')).toBe('/unirse/K7M2QX')
  })
})
