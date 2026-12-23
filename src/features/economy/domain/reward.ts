import { buildContext, type Context } from './context'
import {
  clampLevel,
  magicDue,
  magicRarities,
  tierLevels,
  tierOf,
  wealthBand,
  wealthTarget,
  type MagicRarity,
  type Tier,
} from './curves'
import type { PurseStatus } from './engine'
import { magicByRarity } from './rules/drift'
import type { Snapshot } from './snapshot'

/**
 * RYT-210 (docs/economy-design.md section 9): how much to give for one moment. The party should
 * reach the next level's target by the end of the level; what is missing, shared among the reward
 * moments left and weighted by this moment, is the middle of a range the DM can roll with dice.
 */
export const momentWeights = {
  low: 0.5,
  moderate: 1,
  high: 1.5,
  minorQuest: 1.5,
  majorQuest: 2.5,
  arcEnd: 4,
} as const
export type Moment = keyof typeof momentWeights
export const moments = Object.keys(momentWeights) as Moment[]

/** The range around the middle: x0.75 to x1.25. */
export const rangeSpread = { low: 0.75, high: 1.25 } as const

/** Non-coin ideas for a party that is above the curve. */
export const nonCoinIdeas = ['favour', 'contact', 'consumable'] as const
export type NonCoinIdea = (typeof nonCoinIdeas)[number]

/** A dice expression with the mean of the suggestion: `count`d`sides` rolled, times `multiplier` gp. */
export type RewardDice = {
  /** What Rytta dice roll (`3d6`, `2d6+3`): a plain expression the database accepts. */
  expression: string
  count: number
  sides: number
  /** A flat number added to the dice (only when the multiplier is 1). */
  flat: number
  /** The roll's total is multiplied by this to give gold (`3d6 × 10`). */
  multiplier: number
  mean: number
  /** Distance from the wanted mean, as a fraction. */
  error: number
}

export type RewardMagic =
  | { kind: 'item'; rarity: MagicRarity; left: number }
  /** Every rarity the tier allots is already held: a consumable of the tier's lowest rarity. */
  | { kind: 'consumable'; rarity: MagicRarity }
  | { kind: 'none' }

/** The purse wealth of an active character, ticked or not. */
export type RewardPurse = { id: string; gp: number }

export type RewardImpact = {
  id: string
  name: string
  beforeGp: number
  afterGp: number
  lowGp: number
  highGp: number
  targetGp: number
  before: PurseStatus
  after: PurseStatus
}

export type RewardCoin = {
  low: number
  mid: number
  high: number
  /** Whole gold each of the selected characters gets from an even split of the middle. */
  each: number
  /** Gold left over when the middle does not divide evenly (0 when it does). */
  remainder: number
  dice: RewardDice
}

/** What a roll was made for: a new moment, party or dice makes an old roll stale. */
export const coinKey = (coin: RewardCoin) =>
  `${coin.dice.expression}|${coin.dice.multiplier}|${coin.mid}`

export type RewardReady = {
  status: 'ready'
  moment: Moment
  weight: number
  level: number
  levelSource: Context['levelSource']
  nextLevel: number
  characters: number
  targetGp: number
  currentGp: number
  gapGp: number
  rewardsLeft: number
  rewardsPerLevel: number
  /** Null when the gap is not positive: the party is above the curve. */
  coin: RewardCoin | null
  ideas: readonly NonCoinIdea[]
  magic: RewardMagic
  tier: Tier
  tierRange: [number, number]
  impact: RewardImpact[]
  /** The level budget left after an even split of the middle (negative: over the target). */
  budgetAfterGp: number
  partial: string[]
  purses: RewardPurse[]
}

export type RewardPlan =
  | { status: 'no-characters' }
  | { status: 'no-level' }
  | { status: 'nobody'; purses: RewardPurse[] }
  | RewardReady

/** Reward moments since the last level-up: the server's count when it sends one, else the DM's
 * manual gold increases (once per reward, the busiest purse). Never both, so nothing counts twice. */
export function momentsSinceLevel(snapshot: Snapshot) {
  // Gold left in the stash is a moment too: the server's count reads the purses' journal alone.
  const stash = snapshot.stash?.reward_groups ?? 0
  if (snapshot.reward_moments_since_level !== undefined)
    return snapshot.reward_moments_since_level + stash
  const perCharacter = new Map<string, number>()
  for (const flow of snapshot.flows)
    if (flow.kind === 'manual' && flow.gold_in > 0)
      perCharacter.set(flow.character_id, (perCharacter.get(flow.character_id) ?? 0) + flow.count)
  return Math.max(0, ...perCharacter.values()) + stash
}

/** A gold amount to a figure a DM says aloud: whole gold, coarser as it grows. */
export function niceGold(value: number) {
  if (value <= 0) return 0
  const step =
    value < 20
      ? 1
      : value < 100
        ? 5
        : value < 500
          ? 10
          : value < 1000
            ? 25
            : value < 5000
              ? 50
              : value < 20000
                ? 100
                : 500
  return Math.max(1, Math.round(value / step) * step)
}

const dieSides = [4, 6, 8, 10, 12, 20, 100] as const
const sidesPenalty: Record<number, number> = {
  6: 0,
  8: 0.5,
  10: 0.5,
  12: 1,
  4: 1.5,
  20: 1.5,
  100: 3,
}
const multipliers = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000] as const
const multiplierPenalty = (multiplier: number) =>
  multiplier === 10 || multiplier === 100 || multiplier === 1000
    ? 0
    : multiplier === 1
      ? 0.5
      : multiplier === 5 || multiplier === 50 || multiplier === 500 || multiplier === 5000
        ? 1
        : 2

/**
 * The dice that give the wanted mean within 5 per cent, the plainest first: two to four dice
 * (a bell shape), a die of six, a multiplier of ten. When nothing is within 5 per cent (a mean
 * under 2 gp) the closest one wins.
 */
export function diceFor(mean: number): RewardDice {
  let best: { dice: RewardDice; score: number } | null = null
  for (const multiplier of multipliers)
    for (const sides of dieSides)
      for (let count = 1; count <= 10; count++) {
        const base = (count * (sides + 1) * multiplier) / 2
        // Only a roll that is paid as it falls (times one) can carry a small flat number.
        const flat = multiplier === 1 ? Math.min(999, Math.max(0, Math.round(mean - base))) : 0
        const got = base + flat
        // A flat number bigger than the dice would make the roll meaningless: look for other dice.
        if (flat > base) continue
        const error = Math.abs(got - mean) / mean
        const countPenalty = count < 2 ? 2 : count > 4 ? (count - 4) * 1.5 : 0
        const score =
          (error > 0.05 ? 100 + error * 100 : error * 20) +
          countPenalty +
          (sidesPenalty[sides] ?? 3) +
          multiplierPenalty(multiplier) +
          (flat > 0 ? 0.5 : 0)
        if (!best || score < best.score)
          best = {
            score,
            dice: {
              expression: `${count}d${sides}${flat > 0 ? `+${flat}` : ''}`,
              count,
              sides,
              flat,
              multiplier,
              mean: got,
              error,
            },
          }
      }
  return best!.dice
}

const statusOf = (gp: number, low: number, high: number): PurseStatus =>
  gp > high ? 'above' : gp < low ? 'below' : 'in'

/**
 * Where each character lands, and what is left over and of the level budget, for the amount the DM
 * is about to give: the suggested middle, or the roll when one is current. An even split in whole gold.
 */
export function impactFor(plan: RewardReady, amount: number) {
  const people = plan.impact.length
  const each = people > 0 ? Math.floor(amount / people) : 0
  const rows = plan.impact.map((row) => {
    const afterGp = row.beforeGp + each
    return { ...row, afterGp, after: statusOf(afterGp, row.lowGp, row.highGp) }
  })
  return {
    rows,
    each,
    remainder: amount - each * people,
    budgetAfterGp: plan.gapGp - amount,
  }
}

/** The lowest rarity with allotment left in the tier; a consumable once the tier's items are held. */
export function magicSuggestion(ctx: Context): RewardMagic {
  if (ctx.level === null || ctx.active.length === 0) return { kind: 'none' }
  const due = magicDue(tierOf(ctx.level), ctx.charter, ctx.active.length)
  const { held } = magicByRarity(ctx)
  for (const rarity of magicRarities) {
    const left = due[rarity] - (held[rarity] ?? 0)
    if (left > 0) return { kind: 'item', rarity, left }
  }
  const lowest = magicRarities.find((rarity) => due[rarity] > 0)
  return lowest ? { kind: 'consumable', rarity: lowest } : { kind: 'none' }
}

/**
 * The suggestion for one moment and the characters who would receive it (default: every active
 * character). `selected` limits the target, the gap and the split to those characters.
 */
export function planReward(
  snapshot: Snapshot,
  moment: Moment,
  selected?: readonly string[],
): RewardPlan {
  const ctx = buildContext(snapshot)
  if (ctx.active.length === 0) return { status: 'no-characters' }
  if (ctx.level === null) return { status: 'no-level' }
  const people = ctx.active.filter((c) => !selected || selected.includes(c.id))
  const purses = ctx.active.map((c) => ({ id: c.id, gp: ctx.wealth.get(c.id) ?? 0 }))
  if (people.length === 0) return { status: 'nobody', purses }

  const level = ctx.level
  const nextLevel = Math.min(20, clampLevel(level) + 1)
  const weight = momentWeights[moment]
  const targetGp = wealthTarget(nextLevel, ctx.charter) * people.length
  // The stash belongs to everybody: part of the group counts its part of it.
  const currentGp = people.reduce(
    (sum, c) => sum + (ctx.wealth.get(c.id) ?? 0),
    (ctx.stashWealth * people.length) / ctx.active.length,
  )
  const gapGp = targetGp - currentGp
  const rewardsLeft = Math.max(1, ctx.charter.rewards_per_level - momentsSinceLevel(snapshot))
  const tier = tierOf(level)

  let coin: RewardCoin | null = null
  let mid = 0
  if (gapGp > 0) {
    mid = niceGold((gapGp / rewardsLeft) * weight)
    coin = {
      low: niceGold(mid * rangeSpread.low),
      mid,
      high: niceGold(mid * rangeSpread.high),
      each: Math.floor(mid / people.length),
      remainder: mid - Math.floor(mid / people.length) * people.length,
      dice: diceFor(mid),
    }
  }

  const band = wealthBand(level, ctx.charter)
  const each = coin ? coin.each : 0
  const impact = people.map((c) => {
    const beforeGp = ctx.wealth.get(c.id) ?? 0
    const afterGp = beforeGp + each
    return {
      id: c.id,
      name: c.name,
      beforeGp,
      afterGp,
      lowGp: band.low,
      highGp: band.high,
      targetGp: band.target,
      before: statusOf(beforeGp, band.low, band.high),
      after: statusOf(afterGp, band.low, band.high),
    }
  })

  return {
    status: 'ready',
    moment,
    weight,
    level,
    levelSource: ctx.levelSource,
    nextLevel,
    characters: people.length,
    targetGp,
    currentGp,
    gapGp,
    rewardsLeft,
    rewardsPerLevel: ctx.charter.rewards_per_level,
    coin,
    ideas: coin ? [] : nonCoinIdeas,
    magic: magicSuggestion(ctx),
    tier,
    tierRange: tierLevels[tier],
    impact,
    budgetAfterGp: gapGp - (coin?.mid ?? 0),
    partial: snapshot.partial,
    purses,
  }
}
