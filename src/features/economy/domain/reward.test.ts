import { describe, expect, it } from 'vitest'
import { damageExpression } from '@/features/dice'
import { wealthTarget } from './curves'
import { character, definition, holding, id, snapshotOf } from './fixtures'
import {
  diceFor,
  impactFor,
  momentWeights,
  momentsSinceLevel,
  niceGold,
  planReward,
  type RewardReady,
} from './reward'
import { defaultCharter } from './snapshot'

const party = (level: number, gold: number, count = 3) =>
  snapshotOf({
    campaign: { party_level: level, level_since: null, suggested_level: null },
    characters: Array.from({ length: count }, (_, i) => character(i + 1, { level, gold })),
  })

const ready = (plan: ReturnType<typeof planReward>) => {
  expect(plan.status).toBe('ready')
  return plan as RewardReady
}

describe('reward arithmetic (economy design section 9)', () => {
  it.each([1, 5, 11, 20])(
    'level %i: gap over the rewards left, weighted, as a x0.75 to x1.25 range',
    (level) => {
      const gold = 10
      const plan = ready(planReward(party(level, gold), 'moderate'))
      const target = wealthTarget(Math.min(20, level + 1), defaultCharter) * 3
      expect(plan.targetGp).toBeCloseTo(target)
      expect(plan.gapGp).toBeCloseTo(target - 30)
      expect(plan.rewardsLeft).toBe(8)
      const raw = (target - 30) / 8
      expect(plan.coin!.mid).toBeGreaterThanOrEqual(raw * 0.95)
      expect(plan.coin!.mid).toBeLessThanOrEqual(raw * 1.05)
      expect(plan.coin!.low).toBeLessThan(plan.coin!.mid)
      expect(plan.coin!.high).toBeGreaterThan(plan.coin!.mid)
      expect(plan.coin!.low / plan.coin!.mid).toBeGreaterThan(0.7)
      expect(plan.coin!.high / plan.coin!.mid).toBeLessThan(1.3)
    },
  )

  it('weights the moment: a major quest is five times a low fight', () => {
    const snapshot = party(5, 100)
    const low = ready(planReward(snapshot, 'low')).coin!.mid
    const major = ready(planReward(snapshot, 'majorQuest')).coin!.mid
    expect(major / low).toBeGreaterThan(4.6)
    expect(major / low).toBeLessThan(5.4)
    expect(momentWeights.arcEnd).toBe(4)
  })

  it('a custom curve replaces the reference table and is not scaled', () => {
    const snapshot = party(5, 0, 2)
    snapshot.charter = {
      ...defaultCharter,
      wealth_factor: 4,
      custom_curve: [
        { level: 1, gp: 100 },
        { level: 20, gp: 100 },
      ],
    }
    const plan = ready(planReward(snapshot, 'moderate'))
    expect(plan.targetGp).toBeCloseTo(200)
    expect(plan.coin!.mid).toBe(niceGold(200 / 8))
  })

  it('above the curve there is no coin, only ideas', () => {
    const plan = ready(planReward(party(5, 5000), 'high'))
    expect(plan.gapGp).toBeLessThan(0)
    expect(plan.coin).toBeNull()
    expect(plan.ideas).toEqual(['favour', 'contact', 'consumable'])
    expect(plan.impact.every((row) => row.afterGp === row.beforeGp)).toBe(true)
  })

  it('with no reward moments left, the whole gap is still shared by one', () => {
    const snapshot = party(5, 100)
    snapshot.reward_moments_since_level = 12
    const plan = ready(planReward(snapshot, 'moderate'))
    expect(plan.rewardsLeft).toBe(1)
    expect(plan.coin!.mid).toBe(niceGold(plan.gapGp))
  })

  it('prefers the server count of moments and never adds the flows to it', () => {
    const snapshot = party(5, 100)
    snapshot.flows = [
      { character_id: id('c', 1), kind: 'manual', gold_in: 50, gold_out: 0, count: 3 },
    ]
    expect(momentsSinceLevel(snapshot)).toBe(3)
    snapshot.reward_moments_since_level = 2
    expect(momentsSinceLevel(snapshot)).toBe(2)
    expect(ready(planReward(snapshot, 'moderate')).rewardsLeft).toBe(6)
  })

  it('without a campaign level it reads the sheets, and without either it says so', () => {
    const fromSheets = party(5, 100)
    fromSheets.campaign.party_level = null
    const plan = ready(planReward(fromSheets, 'moderate'))
    expect(plan.level).toBe(5)
    expect(plan.levelSource).toBe('sheets')
    const none = party(5, 100)
    none.campaign.party_level = null
    none.characters = none.characters.map((c) => ({ ...c, level: null }))
    expect(planReward(none, 'moderate').status).toBe('no-level')
  })

  it('answers for nobody and for no characters', () => {
    expect(planReward(snapshotOf(), 'moderate').status).toBe('no-characters')
    expect(planReward(party(5, 100), 'moderate', []).status).toBe('nobody')
  })

  it('the selected characters alone set the target, the gap and the split', () => {
    const snapshot = party(5, 100, 3)
    const all = ready(planReward(snapshot, 'moderate'))
    const two = ready(planReward(snapshot, 'moderate', [id('c', 1), id('c', 2)]))
    expect(two.characters).toBe(2)
    expect(two.targetGp).toBeCloseTo((all.targetGp / 3) * 2)
    expect(two.impact).toHaveLength(2)
    expect(two.coin!.each).toBe(Math.floor(two.coin!.mid / 2))
    expect(two.coin!.each * 2 + two.coin!.remainder).toBe(two.coin!.mid)
    expect(Number.isInteger(two.coin!.each)).toBe(true)
  })

  it('an absent character is not part of the party', () => {
    const snapshot = party(5, 100, 3)
    snapshot.characters[2] = { ...snapshot.characters[2]!, status: 'absent' }
    expect(ready(planReward(snapshot, 'moderate')).characters).toBe(2)
  })

  it('purse wealth counts non-magic holdings and not quest items', () => {
    const snapshot = party(5, 0, 1)
    snapshot.definitions = [
      definition(1, { value_gp: 100 }),
      definition(2, { category: 'quest', value_gp: 9999 }),
    ]
    snapshot.holdings = [holding(1, 1, 2), holding(1, 2, 1)]
    expect(ready(planReward(snapshot, 'moderate')).currentGp).toBe(200)
  })

  it('impact follows the amount given: a roll moves the rows, the remainder and the budget', () => {
    const plan = ready(planReward(party(5, 100), 'moderate'))
    const middle = impactFor(plan, plan.coin!.mid)
    expect(middle.each).toBe(Math.floor(plan.coin!.mid / 3))
    const bigger = impactFor(plan, 1000)
    expect(bigger.each).toBe(333)
    expect(bigger.remainder).toBe(1)
    expect(bigger.rows[0]!.afterGp).toBe(100 + 333)
    expect(bigger.budgetAfterGp).toBeCloseTo(plan.gapGp - 1000)
  })

  it('impact: where each character lands on the band and what is left of the budget', () => {
    const plan = ready(planReward(party(5, 100), 'majorQuest'))
    expect(plan.impact[0]!.before).toBe('below')
    expect(plan.impact[0]!.afterGp).toBeCloseTo(100 + plan.coin!.each)
    expect(plan.budgetAfterGp).toBeCloseTo(plan.gapGp - plan.coin!.mid)
  })
})

describe('magic still due', () => {
  it('names the lowest rarity with allotment left in the tier', () => {
    const plan = ready(planReward(party(5, 100), 'moderate'))
    // Tier 5-10: one common and one uncommon each, three characters.
    expect(plan.magic).toEqual({ kind: 'item', rarity: 'common', left: 3 })
  })

  it('moves up once a rarity is full, then falls back to a consumable of the lowest rarity', () => {
    const snapshot = party(5, 100)
    snapshot.definitions = [
      definition(1, { category: 'weapon', rarity: 'common', properties: { attackBonus: 1 } }),
      definition(2, { category: 'weapon', rarity: 'uncommon' }),
    ]
    snapshot.holdings = [holding(1, 1, 3), holding(1, 2, 2)]
    expect(ready(planReward(snapshot, 'moderate')).magic).toMatchObject({
      kind: 'item',
      rarity: 'uncommon',
      left: 1,
    })
    snapshot.holdings = [holding(1, 1, 3), holding(1, 2, 3)]
    expect(ready(planReward(snapshot, 'moderate')).magic).toEqual({
      kind: 'consumable',
      rarity: 'common',
    })
  })

  it('says nothing is due at level 1 or with a magic factor of zero', () => {
    expect(ready(planReward(party(1, 10), 'moderate')).magic).toEqual({ kind: 'none' })
    const snapshot = party(11, 10)
    snapshot.charter = { ...defaultCharter, magic_factor: 0 }
    expect(ready(planReward(snapshot, 'moderate')).magic).toEqual({ kind: 'none' })
  })
})

describe('RYT-265 gold that is already in the stash', () => {
  it('lowers what the party still needs, each part of the group its part', () => {
    const snapshot = party(5, 100)
    const stash = { gold: 200, holdings: [], river: [], reward_groups: 1 }
    const people = snapshot.characters.length
    const before = ready(planReward(snapshot, 'moderate'))
    const after = ready(planReward({ ...snapshot, stash }, 'moderate'))
    expect(after.currentGp - before.currentGp).toBe(200)
    expect(before.rewardsLeft - after.rewardsLeft).toBe(1)
    const one = [snapshot.characters[0]!.id]
    expect(
      ready(planReward({ ...snapshot, stash }, 'moderate', one)).currentGp -
        ready(planReward(snapshot, 'moderate', one)).currentGp,
    ).toBeCloseTo(200 / people)
  })
})

describe('the dice that share the suggestion mean', () => {
  const means = [1, 3, 8, 15, 30, 55, 105, 200, 340, 870, 2600, 7200, 18000, 64000, 250000]
  it.each(means)('mean %i is within 5 per cent and rolls in Rytta dice', (mean) => {
    const dice = diceFor(mean)
    // Under 5 gp the smallest die is already further away: the closest one wins.
    if (mean >= 5) expect(dice.error).toBeLessThanOrEqual(0.05)
    expect(dice.mean).toBe((dice.count * (dice.sides + 1) * dice.multiplier) / 2 + dice.flat)
    // The roll is a plain expression the dice feature parses and the database accepts.
    expect(damageExpression(dice.expression, 0)).toBe(dice.expression)
    expect(dice.multiplier === 1 || dice.flat === 0).toBe(true)
  })

  it.each(means)('mean %i never leans on a flat number bigger than its dice', (mean) => {
    const dice = diceFor(mean)
    expect(dice.flat).toBeLessThanOrEqual((dice.count * (dice.sides + 1)) / 2)
  })

  it('prefers a plain shape: a mean of 105 is 3d6 times 10', () => {
    expect(diceFor(105)).toMatchObject({ expression: '3d6', multiplier: 10 })
  })
})
