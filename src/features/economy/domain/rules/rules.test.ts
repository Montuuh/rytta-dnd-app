import { describe, expect, it } from 'vitest'
import { buildContext } from '../context'
import { character, definition, holding, id, listing, shop, snapshotOf } from '../fixtures'
import type { RawFinding } from '../findings'
import type { Snapshot } from '../snapshot'
import { c1, c2, c3, c4, c5 } from './contradictions'
import { d1, d2, d3, d4, d5, d6 } from './drift'
import { h1 } from './housekeeping'
import { m1, m2, m3 } from './money'

const run = (
  rule: (ctx: ReturnType<typeof buildContext>) => RawFinding[],
  patch: Partial<Snapshot>,
) => rule(buildContext(snapshotOf(patch)))

const hero = character(1)
const potion = definition(1, { name: 'Healing potion', category: 'consumable', value_gp: 50 })

describe('RYT-208 money machines', () => {
  const machine = {
    characters: [hero],
    definitions: [potion],
    shops: [shop(1, { resale_percent: 60, modifiers: [{ character_id: hero.id, percent: -50 }] })],
    listings: [listing(1, 1, 1, 50)],
  }

  it('M1 finds a resale above the purchase and prices the loop', () => {
    const [finding] = run(m1, machine)
    expect(finding).toMatchObject({
      rule: 'M1',
      severity: 'critical',
      exposure: 'full',
      params: { purchaseGp: 25, quoteGp: 30, profitGp: 5, fixResale: 50 },
    })
  })
  it('M1 stays quiet when the resale cannot beat the purchase', () => {
    expect(run(m1, { ...machine, shops: [shop(1, { resale_percent: 50 })] })).toEqual([])
  })
  it('M1 is a warning under approval and a note in a closed shop; stock does not lower it', () => {
    const approval = { ...machine, shops: [{ ...machine.shops[0]!, mode: 'approval' as const }] }
    expect(run(m1, approval)[0]!.severity).toBe('warning')
    const closed = { ...machine, shops: [{ ...machine.shops[0]!, is_open: false }] }
    expect(run(m1, closed)).toEqual([])
    const limited = { ...machine, listings: [listing(1, 1, 1, 50, { stock: 1 })] }
    expect(run(m1, limited)[0]!.severity).toBe('critical')
  })

  const arbitrage = {
    characters: [hero],
    definitions: [definition(1, { name: 'Rope', value_gp: 1 })],
    shops: [shop(1), shop(2)],
    listings: [listing(1, 1, 1, 0.8, { stock: 20 }), listing(2, 2, 1, 2.4)],
  }
  it('M2 finds buying here and selling there, with the most a limited stock can earn', () => {
    const [finding] = run(m2, arbitrage)
    expect(finding).toMatchObject({
      rule: 'M2',
      subject: `item:${id('d', 1)}`,
      params: { purchaseGp: 0.8, quoteGp: 1.2, profitGp: 0.4, maxGp: 8, stock: 20 },
    })
  })
  it('M2 reads the exact server resale base: the DM value when the seller does not list it', () => {
    const [finding] = run(m2, {
      ...arbitrage,
      definitions: [definition(1, { name: 'Rope', value_gp: 3 })],
      listings: [listing(1, 1, 1, 0.8)],
    })
    expect(finding!.params.quoteGp).toBe(1.5)
  })
  it('M2 stays quiet when no shop quotes more than the purchase', () => {
    expect(
      run(m2, { ...arbitrage, listings: [listing(1, 1, 1, 0.8), listing(2, 2, 1, 1.2)] }),
    ).toEqual([])
  })
  it('M2 ignores a seller the buyer cannot see', () => {
    const hidden = { ...arbitrage, shops: [shop(1), shop(2, { visibility: 'hidden' as const })] }
    expect(run(m2, hidden)).toEqual([])
  })

  const supplies = definition(2, { category: 'consumable', properties: { rations: 1 } })
  it('M3 finds supplies far below the price of rations', () => {
    const [finding] = run(m3, {
      characters: [hero],
      definitions: [supplies],
      shops: [shop(1)],
      listings: [listing(1, 1, 2, 0.05)],
    })
    expect(finding).toMatchObject({ rule: 'M3', params: { fixPriceGp: 0.5 } })
  })
  it('M3 stays quiet at a fair price', () => {
    expect(
      run(m3, {
        characters: [hero],
        definitions: [supplies],
        shops: [shop(1)],
        listings: [listing(1, 1, 2, 0.5)],
      }),
    ).toEqual([])
  })
})

describe('RYT-208 contradictions', () => {
  const twoShops = (a: number, b: number) => ({
    characters: [hero],
    definitions: [potion],
    shops: [shop(1), shop(2)],
    listings: [listing(1, 1, 1, a), listing(2, 2, 1, b)],
  })
  it('C1 finds one item at unrelated prices', () => {
    expect(run(c1, twoShops(25, 50))[0]).toMatchObject({ rule: 'C1', params: { times: 2 } })
  })
  it('C1 stays quiet within the tolerance', () => {
    expect(run(c1, twoShops(25, 30))).toEqual([])
  })

  const sword = (patch = {}) =>
    definition(3, {
      name: 'Longsword +1',
      category: 'weapon',
      rarity: 'uncommon',
      value_gp: 120,
      properties: { attackBonus: 1, damageBonus: 1, dice: '1d8', damageType: 'slashing' },
      ...patch,
    })
  it('C2 finds a price below the band of its rarity, with the reference and the base added', () => {
    const [finding] = run(c2, {
      definitions: [sword()],
      pack_bases: [
        {
          key: 'longsword',
          category: 'weapon',
          cost_gp: 15,
          properties: { dice: '1d8', damageType: 'slashing' },
        },
      ],
    })
    expect(finding).toMatchObject({
      text: 'C2.low',
      params: { refGp: 415, rarityGp: 400, baseGp: 15, lowGp: 200 },
    })
  })
  it('C2 finds a price above the band and stays quiet inside it', () => {
    expect(run(c2, { definitions: [sword({ value_gp: 3000 })] })[0]!.text).toBe('C2.high')
    expect(run(c2, { definitions: [sword({ value_gp: 415 })] })).toEqual([])
  })

  it('C3 finds a +2 sword marked uncommon', () => {
    const [finding] = run(c3, {
      definitions: [sword({ properties: { attackBonus: 2, damageBonus: 2 } })],
    })
    expect(finding).toMatchObject({ rule: 'C3', params: { bonus: 2, impliedRarity: 'rare' } })
  })
  it('C3 stays quiet when the rarity matches, and reads shields and armor by their own rule', () => {
    expect(run(c3, { definitions: [sword()] })).toEqual([])
    expect(
      run(c3, {
        definitions: [
          definition(4, { category: 'shield', rarity: 'uncommon', properties: { acBonus: 3 } }),
          definition(5, { category: 'armor', rarity: 'uncommon', properties: { acBonus: 1 } }),
        ],
      }).map((f) => f.subject),
    ).toEqual([`item:${id('d', 5)}`])
  })

  it('C4 finds a consumable at the permanent value', () => {
    const scroll = definition(6, { category: 'consumable', rarity: 'uncommon', value_gp: 400 })
    expect(run(c4, { definitions: [scroll] })[0]!.text).toBe('C4.consumable')
  })
  it('C4 finds a permanent item at the consumable value, and keeps spell scrolls at full value', () => {
    const ring = definition(6, { category: 'gear', rarity: 'uncommon', value_gp: 220 })
    expect(run(c4, { definitions: [ring] })[0]!.text).toBe('C4.permanent')
    const spell = definition(7, {
      name: 'Spell scroll',
      category: 'consumable',
      rarity: 'uncommon',
      value_gp: 400,
    })
    expect(run(c4, { definitions: [spell] })).toEqual([])
  })
  it('C4 stays quiet for a consumable at half value', () => {
    expect(
      run(c4, {
        definitions: [definition(6, { category: 'consumable', rarity: 'uncommon', value_gp: 200 })],
      }),
    ).toEqual([])
  })

  it('C5 finds look-alikes with far-apart values, across accents and case', () => {
    const [finding] = run(c5, {
      definitions: [
        definition(1, { name: 'Poción de curación', value_gp: 50 }),
        definition(2, { name: 'POCION DE CURACION', value_gp: 200 }),
      ],
    })
    expect(finding).toMatchObject({ rule: 'C5', subject: `item:${id('d', 1)}|item:${id('d', 2)}` })
  })
  it('C5 stays quiet for close values, other names and archived copies', () => {
    expect(
      run(c5, {
        definitions: [
          definition(1, { name: 'Rope', value_gp: 1 }),
          definition(2, { name: 'rope', value_gp: 1.2 }),
          definition(3, { name: 'Rope', value_gp: 10, archived: true }),
          definition(4, { name: 'Torch', value_gp: 10 }),
        ],
      }),
    ).toEqual([])
  })
})

describe('RYT-208 drift', () => {
  it('D1 finds a purse above its band and one below it', () => {
    const findings = run(d1, {
      characters: [character(1, { gold: 3000 }), character(2, { gold: 100 }), character(3)],
    })
    expect(findings.map((f) => f.text)).toEqual(['D1.above', 'D1.below'])
    expect(findings[0]!.params).toMatchObject({ times: 3.8, lowGp: 394, highGp: 1575 })
  })
  it('D1 stays quiet inside the band and without a level', () => {
    expect(run(d1, { characters: [character(1)] })).toEqual([])
    expect(
      run(d1, {
        campaign: { party_level: null, level_since: null, suggested_level: null },
        characters: [character(1, { gold: 9000, level: null })],
      }),
    ).toEqual([])
  })
  it('D1 falls back to the highest complete sheet when the party level is unset', () => {
    const ctx = buildContext(
      snapshotOf({
        campaign: { party_level: null, level_since: null, suggested_level: null },
        characters: [character(1, { gold: 9000, level: 5 })],
      }),
    )
    expect(ctx.levelSource).toBe('sheets')
    expect(d1(ctx)).toHaveLength(1)
  })

  const trio = (a: number, b: number, c: number) => [
    character(1, { gold: a }),
    character(2, { gold: b }),
    character(3, { gold: c }),
  ]
  it('D2 finds one character holding most of the purse', () => {
    expect(run(d2, { characters: trio(3000, 100, 100) })[0]).toMatchObject({
      subject: `char:${id('c', 1)}|wealth`,
      params: { share: 94 },
    })
  })
  it('D2 stays quiet when the purse is shared', () => {
    expect(run(d2, { characters: trio(800, 700, 600) })).toEqual([])
  })

  const rare = definition(1, { name: 'Wand', category: 'gear', rarity: 'rare' })
  const heroes = [character(1), character(2), character(3), character(4)]
  it('D3 finds magic ahead of the tier: more than allotted, and two rarities above', () => {
    const findings = run(d3, {
      characters: heroes,
      definitions: [rare, definition(2, { name: 'Blade', rarity: 'very_rare' })],
      holdings: [holding(1, 1), holding(2, 2)],
    })
    expect(findings.map((f) => f.text).sort()).toEqual(['D3.count', 'D3.count', 'D3.item'])
    expect(findings.find((f) => f.subject === 'tier:mid|rarity:rare')!.params).toMatchObject({
      held: 1,
      due: 0,
    })
  })
  it('D3 stays quiet within the allotment and ignores Player stacks', () => {
    expect(
      run(d3, {
        characters: heroes,
        definitions: [rare, definition(2, { rarity: 'uncommon' })],
        holdings: [holding(1, 2), holding(2, 1, 1, 'player')],
      }),
    ).toEqual([])
  })

  const store = {
    definitions: [definition(1, { name: 'Torch', value_gp: 1 })],
    shops: [shop(1)],
    listings: [listing(1, 1, 1, 100)],
  }
  it('D4 finds a purse that dwarfs every listing', () => {
    const subjects = run(d4, { ...store, characters: [character(1, { gold: 5000 })] }).map(
      (f) => f.subject,
    )
    expect(subjects).toContain('party:rich')
  })
  it('D4 finds a tier with nothing of its rarity on sale, and stays quiet when it is stocked', () => {
    const none = run(d4, { ...store, characters: [character(1, { gold: 100 })] })
    expect(none.map((f) => f.subject)).toEqual(['party:tier-mid'])
    const stocked = run(d4, {
      characters: [character(1, { gold: 100 })],
      definitions: [definition(1, { rarity: 'uncommon', value_gp: 400 })],
      shops: [shop(1)],
      listings: [listing(1, 1, 1, 400)],
    })
    expect(stocked).toEqual([])
  })

  it('D5 finds a shop the median purse cannot reach', () => {
    expect(run(d5, { ...store, characters: [character(1, { gold: 5 })] })[0]!.subject).toBe(
      `shop:${id('a', 1)}|reach`,
    )
  })
  it('D5 stays quiet when the purse reaches the cheapest listing', () => {
    expect(run(d5, { ...store, characters: [character(1, { gold: 500 })] })).toEqual([])
  })

  const history = (purchases: number) =>
    [100, 200, 300].map((gold, index) => ({
      level: index + 2,
      at: `2026-1${index}-01T00:00:00Z`,
      purses: [{ character_id: hero.id, gold, purchases }],
    }))
  it('D6 finds gold that rose across three level-ups without a purchase', () => {
    expect(run(d6, { characters: [hero], level_history: history(0) })[0]).toMatchObject({
      params: { fromGp: 100, toGp: 300 },
    })
  })
  it('D6 stays quiet when the character bought something', () => {
    expect(run(d6, { characters: [hero], level_history: history(1) })).toEqual([])
  })
})

describe('RYT-208 housekeeping', () => {
  it('H1 gathers held and listed items without any value', () => {
    const [finding] = run(h1, {
      characters: [hero],
      definitions: [definition(1, { name: 'Odd stone' }), definition(2, { name: 'Bauble' })],
      holdings: [holding(1, 1)],
      shops: [shop(1)],
      listings: [listing(1, 1, 2, 5)],
    })
    expect(finding).toMatchObject({ rule: 'H1', params: { count: 2, names: 'Bauble, Odd stone' } })
  })
  it('H1 stays quiet when every item has a value or a reference', () => {
    expect(
      run(h1, {
        characters: [hero],
        definitions: [
          definition(1, { value_gp: 5 }),
          definition(2, { pack: { cost_gp: 2 } }),
          definition(3, { rarity: 'rare' }),
        ],
        holdings: [holding(1, 1), holding(1, 2), holding(1, 3)],
      }),
    ).toEqual([])
  })
})
