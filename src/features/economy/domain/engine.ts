import { buildContext, median, type Context } from './context'
import {
  charterSummary,
  magicDue,
  magicRarities,
  tierLevels,
  tierOf,
  wealthBand,
  wealthTarget,
  type MagicRarity,
  type Tier,
} from './curves'
import {
  applyAcknowledgements,
  bySeverity,
  classOrder,
  countsForHome,
  type Finding,
  type FindingClass,
  type RawFinding,
  type TextId,
} from './findings'
import { withoutEventPrices } from './market'
import { rarityBands, isMagic } from './reference'
import { c1, c2, c3, c4, c5 } from './rules/contradictions'
import { c6 } from './rules/c6'
import { d1, d2, d3, d4, d5, d6, magicByRarity } from './rules/drift'
import { h1 } from './rules/housekeeping'
import { h2 } from './rules/h2'
import { m1, m2, m3 } from './rules/money'
import type { Acknowledgement, Snapshot } from './snapshot'

const rules: ((ctx: Context) => RawFinding[])[] = [
  m1,
  m2,
  m3,
  c1,
  c2,
  c3,
  c4,
  c5,
  c6,
  d1,
  d2,
  d3,
  d4,
  d5,
  d6,
  h1,
  h2,
]

export type PurseStatus = 'in' | 'above' | 'below'
export type Purse = {
  id: string
  name: string
  absent: boolean
  wealthGp: number
  lowGp: number
  highGp: number
  targetGp: number
  /** wealth / target */
  times: number
  status: PurseStatus
}

export type Budget = {
  level: number
  nextLevel: number
  targetGp: number
  currentGp: number
  gapGp: number
  characters: number
  rewardsLeft: number
  rewardsPerLevel: number
}

export type AllotmentRow = { rarity: MagicRarity; held: number; due: number }
export type RulerMark = {
  definitionId: string
  label: string
  gp: number
  flagged: boolean
  /** Why a flagged item is marked: the wording of the finding that marks it. */
  reason?: TextId
}

export type Analysis = {
  level: number | null
  levelSource: 'campaign' | 'sheets' | 'none'
  tier: Tier | null
  tierRange: [number, number] | null
  charter: ReturnType<typeof charterSummary>
  findings: Finding[]
  open: Finding[]
  accepted: Finding[]
  /** Accepted findings that no rule raises any more: still revocable. */
  orphans: Acknowledgement[]
  byClass: Record<FindingClass, Finding[]>
  /** Money machines and contradictions waiting for the DM: the command centre home count. */
  homeCount: number
  purses: Purse[]
  /** RYT-265: what the group's stash is worth; the budget and the allotment count it too. */
  stashGp: number
  /** The part of it that is gold; the rest is what its things are worth. */
  stashGoldGp: number
  budget: Budget | null
  allotment: AllotmentRow[] | null
  ruler: { bands: ReturnType<typeof rarityBands>; marks: RulerMark[] }
  /** The snapshot has no character and no shop: nothing to analyse yet. */
  empty: boolean
  partial: string[]
}

const tokens = /(shop|listing|item):([a-z0-9-]+)/g

/** Reward moments since the last level-up: the DM's gold increases, once per reward (the busiest purse). */
function rewardMoments(snapshot: Snapshot) {
  const perCharacter = new Map<string, number>()
  for (const flow of snapshot.flows)
    if (flow.kind === 'manual' && flow.gold_in > 0)
      perCharacter.set(flow.character_id, (perCharacter.get(flow.character_id) ?? 0) + flow.count)
  return Math.max(0, ...perCharacter.values()) + (snapshot.stash?.reward_groups ?? 0)
}

export function analyze(snapshot: Snapshot): Analysis {
  // RYT-212: the rules read prices without active market events, so an event raises no finding.
  const ctx = buildContext(withoutEventPrices(snapshot))
  const revisions = new Map<string, number>()
  for (const shop of snapshot.shops) revisions.set(`shop:${shop.id}`, shop.revision)
  for (const listing of snapshot.listings) revisions.set(`listing:${listing.id}`, listing.revision)
  for (const definition of snapshot.definitions)
    revisions.set(`item:${definition.id}`, definition.revision)
  const revisionsOf = (subject: string) => {
    const found: Record<string, number> = {}
    for (const [, kind, id] of subject.matchAll(tokens)) {
      const revision = revisions.get(`${kind}:${id}`)
      if (revision !== undefined) found[`${kind}:${id}`] = revision
    }
    return found
  }

  const raw = rules.flatMap((rule) => rule(ctx))
  const findings = applyAcknowledgements(raw, snapshot.acknowledgements, revisionsOf).sort(
    bySeverity,
  )
  const open = findings.filter((finding) => !finding.acknowledged)
  const accepted = findings.filter((finding) => finding.acknowledged)
  const live = new Set(findings.map((finding) => finding.key))
  const orphans = snapshot.acknowledgements.filter((ack) => !live.has(`${ack.rule}|${ack.subject}`))
  const byClass = Object.fromEntries(
    classOrder.map((kind) => [kind, open.filter((finding) => finding.class === kind)]),
  ) as Record<FindingClass, Finding[]>

  const level = ctx.level
  const purses: Purse[] =
    level === null
      ? []
      : ctx.characters.map((character) => {
          const band = wealthBand(level, ctx.charter)
          const wealthGp = ctx.wealth.get(character.id) ?? 0
          return {
            id: character.id,
            name: character.name,
            absent: character.status === 'absent',
            wealthGp,
            lowGp: band.low,
            highGp: band.high,
            targetGp: band.target,
            times: band.target > 0 ? wealthGp / band.target : 0,
            status: wealthGp > band.high ? 'above' : wealthGp < band.low ? 'below' : 'in',
          }
        })

  let budget: Budget | null = null
  if (level !== null && ctx.active.length > 0) {
    const nextLevel = Math.min(20, level + 1)
    const targetGp = wealthTarget(nextLevel, ctx.charter) * ctx.active.length
    const currentGp = ctx.active.reduce(
      (sum, c) => sum + (ctx.wealth.get(c.id) ?? 0),
      ctx.stashWealth,
    )
    budget = {
      level,
      nextLevel,
      targetGp,
      currentGp,
      gapGp: targetGp - currentGp,
      characters: ctx.active.length,
      rewardsPerLevel: ctx.charter.rewards_per_level,
      rewardsLeft: Math.max(1, ctx.charter.rewards_per_level - rewardMoments(snapshot)),
    }
  }

  let allotment: AllotmentRow[] | null = null
  const tier = level === null ? null : tierOf(level)
  if (tier && ctx.active.length > 0) {
    const due = magicDue(tier, ctx.charter, ctx.active.length)
    const { held } = magicByRarity(ctx)
    allotment = magicRarities.map((rarity) => ({
      rarity,
      held: held[rarity] ?? 0,
      due: due[rarity],
    }))
  }

  const flagged = new Map<string, RulerMark>()
  for (const finding of findings)
    // The ruler draws prices: a power-versus-rarity finding (C3) has no price to mark.
    if (finding.mark && finding.text !== 'C3' && !finding.acknowledged)
      flagged.set(finding.mark.definitionId, {
        ...finding.mark,
        flagged: true,
        reason: finding.text,
      })
  const marks: RulerMark[] = [...flagged.values()]
  for (const definition of snapshot.definitions)
    if (
      !flagged.has(definition.id) &&
      !definition.archived &&
      isMagic(definition) &&
      (definition.value_gp ?? 0) > 0
    )
      marks.push({
        definitionId: definition.id,
        label: definition.name,
        gp: definition.value_gp!,
        flagged: false,
      })

  return {
    level,
    levelSource: ctx.levelSource,
    tier,
    tierRange: tier ? tierLevels[tier] : null,
    charter: charterSummary(snapshot.charter),
    findings,
    open,
    accepted,
    orphans,
    byClass,
    homeCount: findings.filter(countsForHome).length,
    purses,
    stashGp: ctx.stashWealth,
    stashGoldGp: snapshot.stash?.gold ?? 0,
    budget,
    allotment,
    ruler: { bands: rarityBands(), marks },
    empty: snapshot.characters.length === 0 && snapshot.shops.length === 0,
    partial: snapshot.partial,
  }
}

/** The median purse, exported for the panel's own sentences. */
export { median }
