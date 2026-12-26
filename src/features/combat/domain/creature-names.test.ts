import { describe, expect, it } from 'vitest'
import type { CreaturePack, MonsterRow } from '@/features/bestiary'
import type { CombatantTemplate } from './combat'
import { creatureNames } from './creature-names'

const pack: CreaturePack = {
  id: '10000000-0000-4000-8000-000000000001',
  ref: 'aaaaaaaa',
  slug: 'srd',
  title_en: 'SRD',
  title_es: 'SRD',
  srd: true,
  version: 1,
  enabled: true,
  hidden: ['ghoul'],
}
const row = (id: string, es: string, en: string): MonsterRow => ({
  id,
  es,
  en,
  cr: '1/4',
  xp: 50,
  pb: 2,
  ac: 15,
  hp: 10,
  init: 2,
  size: ['small'],
  type: 'fey',
  pages: { en: 0, es: 0 },
})
const rows = [row('goblin', 'Goblin', 'Goblin'), row('ghoul', 'Gul', 'Ghoul')]
const template = (over: Partial<CombatantTemplate>): CombatantTemplate => ({
  id: '20000000-0000-4000-8000-000000000001',
  name: 'Vigía de sal',
  side: 'enemy',
  max_hp: 22,
  armor_class: 14,
  initiative_bonus: 1,
  legendary_max: 0,
  notes: 'Traiciona al grupo en el faro',
  revision: 1,
  ...over,
})

describe('RYT-257 creature names for the campaign search', () => {
  it('lists the enabled packs without their hidden creatures, and the campaign own ones', () => {
    const names = creatureNames([template({})], [{ pack, rows }], 'es')
    expect(names.map((creature) => creature.name)).toEqual(['Vigía de sal', 'Goblin'])
    expect(creatureNames([], [{ pack: { ...pack, enabled: false }, rows }], 'es')).toEqual([])
    // One that only started from an official creature does not stand for it.
    const [copy] = creatureNames([template({ srd_id: 'goblin' })], [{ pack, rows }], 'es')
    expect(copy).not.toHaveProperty('srdId')
  })

  it('shows a campaign version in place of the official creature, found by both names', () => {
    const version = template({ name: 'Goblin de marea', srd_id: 'goblin', srd_override: true })
    const names = creatureNames([version], [{ pack, rows }], 'es')
    expect(names).toEqual([
      {
        key: `hb:${version.id}`,
        name: 'Goblin de marea',
        altName: 'Goblin',
        // What was pinned as the official one is found again (RYT-268).
        srdId: 'goblin',
        cr: null,
        ac: 14,
        hp: 22,
      },
    ])
  })

  it('never carries the notes of the DM', () => {
    expect(JSON.stringify(creatureNames([template({})], [], 'es'))).not.toContain('Traiciona')
  })
})
