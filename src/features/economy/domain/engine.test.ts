import { describe, expect, it } from 'vitest'
import { analyze } from './engine'
import { character, definition, holding, id, listing, shop, snapshotOf } from './fixtures'
import { RULES_VERSION, bucket } from './findings'
import { referencePrice, rarityBand, impliedRarity } from './reference'
import { defaultCharter } from './snapshot'

const hero = character(1)
const potion = definition(1, { name: 'Healing potion', category: 'consumable', value_gp: 50 })
const machine = (resale = 60, price = 50) =>
  snapshotOf({
    characters: [hero],
    definitions: [potion],
    shops: [
      shop(1, { resale_percent: resale, modifiers: [{ character_id: hero.id, percent: -50 }] }),
    ],
    listings: [listing(1, 1, 1, price)],
  })

describe('RYT-208 fingerprints and acknowledgements', () => {
  it('buckets on a 1.25x log scale: close values share one, a doubling does not', () => {
    expect(bucket(100)).toBe(bucket(105))
    expect(bucket(100)).not.toBe(bucket(200))
    expect(bucket(0)).toBe(0)
  })

  it('stays silent while the inputs hold and says "changed" when they move', () => {
    const open = analyze(machine())
    const finding = open.open.find((f) => f.rule === 'M1')!
    expect(finding.changed).toBe(false)
    const ack = {
      id: id('e', 1),
      rule: 'M1',
      subject: finding.subject,
      fingerprint: finding.fingerprint,
      rules_version: RULES_VERSION,
      note: 'Bera is a merchant',
    }
    const accepted = analyze({ ...machine(), acknowledgements: [ack] })
    expect(accepted.open.filter((f) => f.rule === 'M1')).toEqual([])
    expect(accepted.accepted[0]).toMatchObject({
      acknowledgementId: ack.id,
      note: 'Bera is a merchant',
    })
    expect(accepted.homeCount).toBe(0)
    // a small drift keeps it silent; the resale doubling brings it back
    expect(analyze({ ...machine(61), acknowledgements: [ack] }).accepted).toHaveLength(1)
    const moved = analyze({ ...machine(90), acknowledgements: [ack] })
    expect(moved.open.find((f) => f.rule === 'M1')).toMatchObject({
      changed: true,
      acknowledgementId: ack.id,
    })
  })

  it('brings a finding back when the rules version changed', () => {
    const finding = analyze(machine()).open.find((f) => f.rule === 'M1')!
    const stale = analyze({
      ...machine(),
      acknowledgements: [
        {
          id: id('e', 1),
          rule: 'M1',
          subject: finding.subject,
          fingerprint: finding.fingerprint,
          rules_version: RULES_VERSION - 1,
          note: null,
        },
      ],
    })
    expect(stale.open.find((f) => f.rule === 'M1')!.changed).toBe(true)
  })

  it('lists an acknowledgement no rule raises any more so it can be revoked', () => {
    const analysis = analyze(
      snapshotOf({
        acknowledgements: [
          {
            id: id('e', 2),
            rule: 'C1',
            subject: 'item:gone',
            fingerprint: 'lo1|hi2',
            rules_version: 1,
            note: null,
          },
        ],
      }),
    )
    expect(analysis.orphans.map((ack) => ack.id)).toEqual([id('e', 2)])
  })

  it('counts unacknowledged money machines and contradictions for the home, never notes', () => {
    const analysis = analyze(
      snapshotOf({
        characters: [character(1, { gold: 9000 })],
        definitions: [definition(1, { name: 'Odd stone' })],
        holdings: [holding(1, 1)],
      }),
    )
    expect(analysis.open.map((f) => f.rule).sort()).toEqual(['D1', 'H1'])
    expect(analysis.homeCount).toBe(0)
    expect(analyze(machine()).homeCount).toBe(1)
  })

  it('keeps the revisions of the shop, listing and item a finding names', () => {
    const snapshot = machine()
    snapshot.shops[0]!.revision = 7
    snapshot.listings[0]!.revision = 3
    const finding = analyze(snapshot).open.find((f) => f.rule === 'M1')!
    expect(finding.revisions).toEqual({ [`shop:${id('a', 1)}`]: 7, [`listing:${id('b', 1)}`]: 3 })
  })
})

describe('RYT-208 purses, budget and allotment', () => {
  it('places each purse on its band and budgets the next level for the active characters', () => {
    const analysis = analyze(
      snapshotOf({
        characters: [
          character(1, { name: 'Arin', gold: 1870 }),
          character(2, { name: 'Bera', gold: 610 }),
          character(3, { name: 'Tomás', gold: 240 }),
          character(4, { name: 'Lio', gold: 930, status: 'absent' }),
        ],
      }),
    )
    expect(analysis.purses.map((p) => [p.name, p.status])).toEqual([
      ['Arin', 'above'],
      ['Bera', 'in'],
      ['Tomás', 'below'],
      ['Lio', 'in'],
    ])
    expect(analysis.budget).toMatchObject({ nextLevel: 6, characters: 3, rewardsLeft: 8 })
    expect(Math.round(analysis.budget!.targetGp)).toBe(3 * 1157)
    expect(analysis.budget!.gapGp).toBeCloseTo(analysis.budget!.targetGp - 2720, 6)
  })

  it('counts the DM gold increases since the last level-up against the rewards per level', () => {
    const analysis = analyze(
      snapshotOf({
        characters: [hero],
        flows: [{ character_id: hero.id, kind: 'manual', gold_in: 50, gold_out: 0, count: 3 }],
      }),
    )
    expect(analysis.budget!.rewardsLeft).toBe(5)
  })

  it('reports the allotment of the tier and an empty campaign', () => {
    const analysis = analyze(
      snapshotOf({
        characters: [hero, character(2)],
        definitions: [definition(1, { rarity: 'uncommon' })],
        holdings: [holding(1, 1)],
      }),
    )
    expect(analysis.allotment).toEqual([
      { rarity: 'common', held: 0, due: 2 },
      { rarity: 'uncommon', held: 1, due: 2 },
      { rarity: 'rare', held: 0, due: 0 },
      { rarity: 'very_rare', held: 0, due: 0 },
    ])
    expect(analyze(snapshotOf()).empty).toBe(true)
    expect(analyze(snapshotOf()).budget).toBeNull()
  })
})

describe('RYT-208 reference prices', () => {
  const bases = [
    {
      key: 'plate',
      category: 'armor',
      cost_gp: 1500,
      properties: { base: 18, armorType: 'heavy' },
    },
  ]
  it('prefers the pack price of a basic item times the price index', () => {
    const rope = definition(1, { pack: { cost_gp: 1 } })
    expect(referencePrice(rope, { price_index: 1.5 }, [])).toEqual({ gp: 1.5, source: 'pack' })
  })
  it('values magic by rarity, halves consumables, keeps spell scrolls whole and adds the base', () => {
    const plate = definition(2, {
      category: 'armor',
      rarity: 'rare',
      properties: { base: 18, armorType: 'heavy' },
    })
    expect(referencePrice(plate, defaultCharter, bases).gp).toBe(5500)
    const potion = definition(3, { category: 'consumable', rarity: 'rare' })
    expect(referencePrice(potion, defaultCharter, []).gp).toBe(2000)
    const scroll = definition(4, {
      name: 'Spell Scroll (3rd)',
      category: 'consumable',
      rarity: 'rare',
    })
    expect(referencePrice(scroll, defaultCharter, []).gp).toBe(4000)
    expect(referencePrice(definition(5, { rarity: 'artifact' }), defaultCharter, []).source).toBe(
      'priceless',
    )
    expect(referencePrice(definition(6), defaultCharter, []).source).toBe('none')
  })
  it('puts the rarity bands at geometric midpoints on a log scale', () => {
    const band = rarityBand('uncommon', definition(1))
    expect(Math.round(band.low)).toBe(200)
    expect(Math.round(band.high)).toBe(1265)
  })
  it('implies rarity from plain bonuses', () => {
    expect(
      impliedRarity(definition(1, { category: 'weapon', properties: { attackBonus: 3 } })),
    ).toBe('very_rare')
    expect(impliedRarity(definition(1, { category: 'ammo', properties: { attackBonus: 1 } }))).toBe(
      'uncommon',
    )
    expect(impliedRarity(definition(1, { category: 'shield', properties: { acBonus: 4 } }))).toBe(
      'rare',
    )
    expect(impliedRarity(definition(1, { category: 'armor', properties: { acBonus: 3 } }))).toBe(
      'legendary',
    )
    expect(
      impliedRarity(definition(1, { category: 'shield', properties: { acBonus: 2 } })),
    ).toBeNull()
  })
})

describe('RYT-265 the group’s stash', () => {
  const blade = definition(2, { name: 'Blade', category: 'weapon', rarity: 'very_rare' })
  const stash = {
    gold: 146,
    holdings: [
      { definition_id: potion.id, source: 'dm' as const, quantity: 2 },
      { definition_id: blade.id, source: 'dm' as const, quantity: 1 },
    ],
    river: [],
    reward_groups: 2,
  }
  const table = snapshotOf({ characters: [hero, character(2)], definitions: [potion, blade] })

  it('counts in the budget and the allotment, and is no purse', () => {
    const before = analyze(table)
    const after = analyze({ ...table, stash })
    expect(before.stashGp).toBe(0)
    const price = referencePrice(potion, table.charter, []).gp ?? 50
    expect(after.stashGp).toBe(146 + 2 * price)
    expect(after.stashGoldGp).toBe(146)
    expect(after.purses).toEqual(before.purses)
    expect(after.budget!.currentGp - before.budget!.currentGp).toBe(after.stashGp)
    expect(before.budget!.rewardsLeft - after.budget!.rewardsLeft).toBe(2)
    expect(after.allotment!.find((row) => row.rarity === 'very_rare')!.held).toBe(1)
  })

  it('names the stash when what came too early lies there', () => {
    const finding = (snapshot: typeof table) =>
      analyze(snapshot).findings.find((f) => f.subject === `item:${blade.id}`)
    expect(finding({ ...table, stash })?.text).toBe('D3.stash')
    // Somebody carries another one: the finding is about that person, as before.
    expect(finding({ ...table, stash, holdings: [holding(1, 2)] })?.text).toBe('D3.item')
  })
})
