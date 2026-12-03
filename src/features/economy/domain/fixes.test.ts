import { describe, expect, it } from 'vitest'
import { analyze } from './engine'
import {
  applyActions,
  applyMerge,
  changesOf,
  fixActionSchema,
  fixOptions,
  fixResultSchema,
  previewFix,
  type FixAction,
} from './fixes'
import { character, definition, holding, id, listing, shop, snapshotOf } from './fixtures'
import { listingMarks, readResale } from './marks'

const hero = character(1)
const potion = definition(1, { name: 'Healing potion', category: 'consumable', value_gp: 50 })
const machine = snapshotOf({
  characters: [hero],
  definitions: [potion],
  shops: [shop(1, { resale_percent: 60, modifiers: [{ character_id: hero.id, percent: -50 }] })],
  listings: [listing(1, 1, 1, 50)],
})

const finding = (rule: string, snapshot = machine) =>
  analyze(snapshot).open.find((f) => f.rule === rule)!

describe('RYT-209 fixes: typed actions on a snapshot', () => {
  it('applies each kind, moves revisions by one and drops a modifier at zero', () => {
    const actions: FixAction[] = [
      { kind: 'listing', listing_id: id('b', 1), revision: 1, price: 70, stock: 4 },
      { kind: 'shop', shop_id: id('a', 1), revision: 1, resale_percent: 40, mode: 'approval' },
      { kind: 'item', definition_id: id('d', 1), revision: 1, value_gp: 60, rarity: 'rare' },
      {
        kind: 'modifier',
        shop_id: id('a', 1),
        character_id: hero.id,
        expected_percent: -50,
        percent: 0,
      },
    ]
    const next = applyActions(machine, actions)
    expect(next.listings[0]).toMatchObject({ price: 70, stock: 4, revision: 2 })
    expect(next.shops[0]).toMatchObject({
      resale_percent: 40,
      mode: 'approval',
      revision: 2,
      modifiers: [],
    })
    expect(next.definitions[0]).toMatchObject({ value_gp: 60, rarity: 'rare', revision: 2 })
    // The original is untouched: the sheet previews without writing.
    expect(machine.shops[0]!.resale_percent).toBe(60)
  })

  it('lists every value that changes, with its before and after', () => {
    const actions: FixAction[] = [
      { kind: 'shop', shop_id: id('a', 1), revision: 1, resale_percent: 50 },
      { kind: 'listing', listing_id: id('b', 1), revision: 1, price: 50 },
    ]
    expect(changesOf(machine, actions)).toEqual([
      {
        kind: 'shop',
        field: 'resale',
        subject: 'Shop 1',
        where: null,
        before: 60,
        after: 50,
      },
    ])
  })

  it('validates what the server answers, including the inverse actions', () => {
    expect(
      fixResultSchema.safeParse({
        applied: [
          { kind: 'shop', id: id('a', 1), before: { revision: 1 }, after: { revision: 2 } },
        ],
        undo: [{ kind: 'shop', shop_id: id('a', 1), revision: 2, resale_percent: 60 }],
      }).success,
    ).toBe(true)
    expect(
      fixActionSchema.safeParse({ kind: 'shop', shop_id: 'x', revision: 1, resale_percent: 101 })
        .success,
    ).toBe(false)
  })
})

describe('RYT-209 fix options come from the engine, not from guesses', () => {
  it('M1: the main fix lowers the resale, and the finding disappears with it', () => {
    const current = analyze(machine)
    const options = fixOptions(machine, current, finding('M1'))
    expect(options[0]!.id).toBe('resale')
    expect(options[0]!.actions).toEqual([
      { kind: 'shop', shop_id: id('a', 1), revision: 1, resale_percent: 50 },
    ])
    const preview = previewFix(machine, current, options[0]!, finding('M1'))
    expect(preview.resolved.map((f) => f.rule)).toEqual(['M1'])
    expect(preview.appeared).toEqual([])
    // Approval only lowers the severity, so it is not offered as a fix: the finding would stay.
    expect(options.map((o) => o.id)).toEqual(expect.arrayContaining(['modifier']))
    const modifier = options.find((o) => o.id === 'modifier')!
    expect(modifier.actions[0]).toMatchObject({ expected_percent: -50, percent: -40 })
  })

  it('M3: sets the price from the supplies the item gives', () => {
    const rations = definition(2, {
      name: 'Trail rations',
      category: 'consumable',
      properties: { rations: 10 },
    })
    const snapshot = snapshotOf({
      characters: [hero],
      definitions: [rations],
      shops: [shop(1, { resale_percent: 0 })],
      listings: [listing(1, 1, 2, 0.5)],
    })
    const [option] = fixOptions(snapshot, analyze(snapshot), finding('M3', snapshot))
    expect(option).toMatchObject({ id: 'price' })
    expect(option!.actions[0]).toMatchObject({ kind: 'listing', price: 5 })
  })

  it('C1: aligning one item across shops is one batch of listing actions', () => {
    const snapshot = snapshotOf({
      characters: [hero],
      definitions: [definition(1, { name: 'Lantern', value_gp: 10 })],
      shops: [
        shop(1, { resale_percent: 0 }),
        shop(2, { resale_percent: 0 }),
        shop(3, { resale_percent: 0 }),
      ],
      listings: [listing(1, 1, 1, 10), listing(2, 2, 1, 30), listing(3, 3, 1, 20)],
    })
    const c1 = finding('C1', snapshot)
    const [option] = fixOptions(snapshot, analyze(snapshot), c1)
    expect(option!.id).toBe('align')
    expect(option!.actions.every((a) => a.kind === 'listing')).toBe(true)
    expect(option!.actions.length).toBeGreaterThan(1)
    const after = analyze(applyActions(snapshot, option!.actions))
    expect(after.open.some((f) => f.rule === 'C1')).toBe(false)
  })

  it('C2 and C3: a raised rarity that strands the price offers to move the price with it', () => {
    const sword = definition(1, {
      name: 'Longsword +2',
      category: 'weapon',
      rarity: 'uncommon',
      value_gp: 400,
      properties: { attackBonus: 2, damageBonus: 2, dice: '1d8', damageType: 'slashing' },
    })
    const snapshot = snapshotOf({ characters: [hero], definitions: [sword] })
    const c3 = finding('C3', snapshot)
    const options = fixOptions(snapshot, analyze(snapshot), c3)
    expect(options.map((o) => o.id)).toContain('rarity')
    const both = options.find((o) => o.id === 'rarityValue')
    // Priced for uncommon, rare goes up to its own reference in the same batch.
    expect(both?.actions[0]).toMatchObject({ kind: 'item', rarity: 'rare' })
  })

  it('C5: offers to align and to merge, and the merge says which one stays', () => {
    const a = definition(1, { name: 'Rope', value_gp: 1 })
    const b = definition(2, { name: 'rope', value_gp: 5 })
    const snapshot = snapshotOf({
      characters: [hero],
      definitions: [a, b],
      shops: [shop(1)],
      listings: [listing(1, 1, 2, 5)],
      holdings: [holding(1, 2)],
    })
    const options = fixOptions(snapshot, analyze(snapshot), finding('C5', snapshot))
    expect(options.map((o) => o.id).sort()).toEqual(['align', 'merge'])
    const merge = options.find((o) => o.id === 'merge')!
    expect(merge.actions).toEqual([])
    expect(merge.merge!.target.id).toBe(b.id)
    const merged = applyMerge(snapshot, a.id, b.id)
    expect(merged.definitions.map((d) => d.id)).toEqual([b.id])
  })

  it('offers nothing for a finding with no fix to apply, or one already accepted', () => {
    const current = analyze(machine)
    const accepted = { ...finding('M1'), acknowledged: true }
    expect(fixOptions(machine, current, accepted)).toEqual([])
    const d1 = analyze(snapshotOf({ characters: [character(1, { gold: 100000 })] })).open.find(
      (f) => f.rule === 'D1',
    )!
    expect(fixOptions(machine, current, d1)).toEqual([])
  })
})

describe('RYT-209 marks beside a listing price', () => {
  it('marks the listing a finding touches and nothing else', () => {
    const snapshot = snapshotOf({
      characters: [hero],
      definitions: [potion, definition(2, { name: 'Torch', value_gp: 1 })],
      shops: [
        shop(1, { resale_percent: 60, modifiers: [{ character_id: hero.id, percent: -50 }] }),
        shop(2, { resale_percent: 0 }),
      ],
      listings: [listing(1, 1, 1, 50), listing(2, 2, 2, 1)],
    })
    const analysis = analyze(snapshot)
    expect(listingMarks(snapshot, analysis, id('b', 1))[0]).toMatchObject({
      kind: 'M1',
      params: { profitGp: 5, character: 'Hero 1' },
    })
    expect(listingMarks(snapshot, analysis, id('b', 2))).toEqual([])
  })

  it('writes the reference for a price outside its rarity', () => {
    const ring = definition(1, {
      name: 'Ring',
      rarity: 'uncommon',
      category: 'gear',
      value_gp: 415,
    })
    const snapshot = snapshotOf({
      characters: [hero],
      definitions: [ring],
      shops: [shop(1, { resale_percent: 0 })],
      listings: [listing(1, 1, 1, 2000)],
    })
    const [mark] = listingMarks(snapshot, analyze(snapshot), id('b', 1))
    expect(mark).toMatchObject({ kind: 'C2.high', params: { rarity: 'uncommon', refGp: 400 } })
  })
})

describe('RYT-209 where a resale starts to pay', () => {
  const snapshot = snapshotOf({
    characters: [hero],
    definitions: [potion],
    shops: [shop(1, { resale_percent: 50, modifiers: [{ character_id: hero.id, percent: -20 }] })],
    listings: [listing(1, 1, 1, 50)],
  })
  it('reads the limit, who sets it and who gains above it', () => {
    expect(readResale(snapshot, id('a', 1), 50)).toMatchObject({
      limit: 80,
      profit: null,
      binding: { character: 'Hero 1', modifier: -20 },
    })
    expect(readResale(snapshot, id('a', 1), 85).profit).toEqual({ character: 'Hero 1', gp: 2.5 })
  })
  it('reads a modifier the slider has not saved yet', () => {
    const slider = (percent: number) =>
      readResale(snapshot, id('a', 1), 60, { characterId: hero.id, percent, only: true }).profit
    expect(slider(-50)).toEqual({ character: 'Hero 1', gp: 5 })
    expect(slider(-40)).toBeNull()
  })
})
