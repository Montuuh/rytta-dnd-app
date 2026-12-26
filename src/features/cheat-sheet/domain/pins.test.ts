import { describe, expect, it } from 'vitest'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { creatureOf, pinKey, pinOf, pinRows, pinsSchema, withPin } from './pins'

const id = '50000000-0000-4000-8000-000000000001'
const fireball: CheatPin = { kind: 'rule', ref: 'spell.fireball', name: 'Bola de fuego' }
const bandit: CheatPin = { kind: 'creature', ref: 'srd:bandit', name: 'Bandido' }
const lantern: CheatPin = { kind: 'item', ref: id, name: 'Farol de niebla' }

describe('RYT-268 what can be pinned', () => {
  it('is what the database takes', () => {
    for (const [kind, ref] of [
      ['rule', 'condition.prone'],
      ['rule', `homebrew.${id}`],
      ['rule', 'spell.3f2a9b01--rain-of-salt'],
      ['creature', 'srd:3f2a9b01--crab'],
      ['creature', `hb:${id}`],
      ['item', id],
    ] as const)
      expect(pinOf(kind, ref, 'Algo'), ref).toEqual({ kind, ref, name: 'Algo' })
    for (const [kind, ref] of [
      ['rule', 'Prone'],
      ['creature', 'bandit'],
      ['creature', 'hb:1'],
      ['item', `hb:${id}`],
    ] as const)
      expect(pinOf(kind, ref, 'Algo'), ref).toBeNull()
  })
  it('carries its name in one line of 120 characters', () => {
    expect(pinOf('item', id, '  Farol \n\tde niebla ')?.name).toBe('Farol de niebla')
    expect([...pinOf('item', id, '🜂'.repeat(130))!.name]).toHaveLength(120)
    expect(pinOf('item', id, ' \n ')).toBeNull()
  })
  it('reads around a pin of a kind it does not know', () => {
    expect(pinsSchema.parse([fireball, { kind: 'map', ref: 'x', name: 'X' }, null])).toEqual([
      fireball,
    ])
  })
})

describe('the pins', () => {
  it('are pinned once and taken away by what they are, not by their name', () => {
    expect(withPin([fireball], { ...fireball, name: 'Fireball' }, true)).toEqual([fireball])
    expect(withPin([fireball], bandit, true)).toEqual([fireball, bandit])
    expect(withPin([fireball, bandit], { ...fireball, name: '' }, false)).toEqual([bandit])
  })
  it('find a creature by its key, and an official one that the DM has changed', () => {
    const own = { key: `hb:${id}`, name: 'Bandido del muelle', srdId: 'bandit' }
    const official = { key: 'srd:bandit', name: 'Bandido' }
    expect(creatureOf([own, official], 'srd:bandit')).toBe(official)
    expect(creatureOf([own], 'srd:bandit')).toBe(own)
    expect(creatureOf([own], `hb:${id}`)).toBe(own)
    expect(creatureOf([{ ...own, srdId: null }], 'srd:bandit')).toBeUndefined()
  })
  it('keep their place while the leaf is read, the one taken away and put back too', () => {
    const shown = [fireball, bandit, lantern]
    const taken = new Set([pinKey(bandit)])
    expect(pinRows(shown, [fireball, lantern], taken)).toEqual([
      { pin: fireball, pinned: true },
      { pin: bandit, pinned: false },
      { pin: lantern, pinned: true },
    ])
    // Put back it is the last one on the server.
    expect(pinRows(shown, [fireball, lantern, bandit], new Set()).map(({ pin }) => pin)).toEqual(
      shown,
    )
    // Taken away on another device, and one more pinned there.
    expect(pinRows([fireball, bandit], [bandit, lantern], new Set())).toEqual([
      { pin: bandit, pinned: true },
      { pin: lantern, pinned: true },
    ])
  })
})
