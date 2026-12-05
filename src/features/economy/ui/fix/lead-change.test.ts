import { describe, expect, it } from 'vitest'
import type { Change } from '../../domain/fixes'
import { leadChange } from './lead-change'

const change = (field: Change['field'], after: Change['after'], kind: Change['kind']): Change => ({
  kind,
  field,
  subject: 'Espada larga +2',
  where: null,
  before: 0,
  after,
})

describe('RYT-209 the change a fix sentence is told from', () => {
  it('rarity and value: "rarity to X" is told from the rarity, not the value listed first', () => {
    const changes = [change('value', 4000, 'item'), change('rarity', 'rare', 'item')]
    expect(leadChange('rarityValue', changes)?.field).toBe('rarity')
    expect(leadChange('rarity', changes)?.field).toBe('rarity')
  })
  it('value: an item value with its listing price leads with the money', () => {
    const changes = [change('value', 4000, 'item'), change('price', 4000, 'listing')]
    expect(leadChange('value', changes)?.after).toBe(4000)
  })
  it('align: several prices lead with the first price', () => {
    const changes = [change('value', 9, 'item'), change('value', 9, 'item')]
    expect(leadChange('align', changes)?.field).toBe('value')
  })
  it('single-change options lead with their only change', () => {
    expect(leadChange('resale', [change('resale', 40, 'shop')])?.after).toBe(40)
    expect(leadChange('merge', [])).toBeUndefined()
  })
})
