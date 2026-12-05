import type { Charter, CharterDraft, CurveAnchor, Tolerance } from './snapshot'

/**
 * The reference wealth of one character by level (gp). Anchors from SRD 5.2.1 "Starting
 * Equipment at Higher Levels": level 1 about 150 gp of starting gear; 5 to 10 is 500 + 1d10 x 25
 * gp (mean 637.5) plus 150; 11 to 16 is 5,000 + 1d10 x 250 (mean 6,375) plus 150; 17 to 20 is
 * 20,000 + 1d10 x 250 (mean 21,375) plus 150. Level 20 is a Rytta extension (x1.15 per level
 * past 17, rounded). The curve between them is a monotone cubic in log space (arithmetic-mean
 * tangents, secant ends) so the SRD's steps become a smooth line.
 */
export const wealthAnchors: readonly CurveAnchor[] = [
  { level: 1, gp: 150 },
  { level: 5, gp: 787.5 },
  { level: 11, gp: 6525 },
  { level: 17, gp: 21525 },
  { level: 20, gp: 32750 },
]

/** How far a purse may stray from its target (divide and multiply) before it is a finding. */
export const toleranceFactor: Record<Tolerance, number> = { strict: 1.5, normal: 2, loose: 3 }

type Point = { x: number; y: number }

/** Monotone cubic Hermite through points (x ascending), evaluated at x; flat outside. */
function monotoneCubic(points: Point[]): (x: number) => number {
  const n = points.length
  if (n === 0) return () => 0
  if (n === 1) return () => points[0]!.y
  const h: number[] = []
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) {
    h.push(points[i + 1]!.x - points[i]!.x)
    d.push((points[i + 1]!.y - points[i]!.y) / h[i]!)
  }
  const m: number[] = new Array<number>(n).fill(0)
  m[0] = d[0]!
  m[n - 1] = d[n - 2]!
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1]! * d[i]! <= 0) m[i] = 0
    else {
      const mean = (d[i - 1]! + d[i]!) / 2
      // The Fritsch-Carlson bound keeps the curve monotone.
      m[i] =
        Math.sign(mean) *
        Math.min(Math.abs(mean), 3 * Math.min(Math.abs(d[i - 1]!), Math.abs(d[i]!)))
    }
  }
  return (x) => {
    if (x <= points[0]!.x) return points[0]!.y
    if (x >= points[n - 1]!.x) return points[n - 1]!.y
    let i = 0
    while (i < n - 2 && x > points[i + 1]!.x) i++
    const t = (x - points[i]!.x) / h[i]!
    const t2 = t * t
    const t3 = t2 * t
    return (
      (2 * t3 - 3 * t2 + 1) * points[i]!.y +
      (t3 - 2 * t2 + t) * h[i]! * m[i]! +
      (-2 * t3 + 3 * t2) * points[i + 1]!.y +
      (t3 - t2) * h[i]! * m[i + 1]!
    )
  }
}

const reference = monotoneCubic(
  wealthAnchors.map((anchor) => ({ x: anchor.level, y: Math.log(anchor.gp) })),
)

export const clampLevel = (level: number) => Math.min(20, Math.max(1, Math.round(level)))

/** The reference wealth of one character at a level, before the charter's factor. */
export const referenceWealth = (level: number) => Math.exp(reference(clampLevel(level)))

/**
 * The expected wealth of one character at a level under a charter: the reference curve times the
 * wealth factor, or the DM's own anchors (log-linear between them, flat beyond), which replace
 * the curve and are not scaled.
 */
export function wealthTarget(
  level: number,
  charter: Pick<Charter, 'wealth_factor' | 'custom_curve'>,
) {
  const custom = charter.custom_curve
  if (custom && custom.length > 0) {
    const sorted = [...custom].sort((a, b) => a.level - b.level)
    const at = clampLevel(level)
    const first = sorted[0]!
    const last = sorted[sorted.length - 1]!
    if (at <= first.level) return first.gp
    if (at >= last.level) return last.gp
    let i = 0
    while (i < sorted.length - 2 && at > sorted[i + 1]!.level) i++
    const a = sorted[i]!
    const b = sorted[i + 1]!
    const t = (at - a.level) / (b.level - a.level)
    return Math.exp(Math.log(Math.max(a.gp, 1)) * (1 - t) + Math.log(Math.max(b.gp, 1)) * t)
  }
  return referenceWealth(level) * charter.wealth_factor
}

/** The band a purse may sit in without being a finding: target / f to target x f. */
export function wealthBand(
  level: number,
  charter: Pick<Charter, 'wealth_factor' | 'custom_curve' | 'tolerance'>,
) {
  const target = wealthTarget(level, charter)
  const factor = toleranceFactor[charter.tolerance]
  return { target, low: target / factor, high: target * factor, factor }
}

export const magicRarities = ['common', 'uncommon', 'rare', 'very_rare'] as const
export type MagicRarity = (typeof magicRarities)[number]

export type Tier = 'start' | 'low' | 'mid' | 'high' | 'top'

export const tierOf = (level: number): Tier => {
  const at = clampLevel(level)
  if (at === 1) return 'start'
  if (at <= 4) return 'low'
  if (at <= 10) return 'mid'
  if (at <= 16) return 'high'
  return 'top'
}

/** The levels each tier covers, for its label. */
export const tierLevels: Record<Tier, [number, number]> = {
  start: [1, 1],
  low: [2, 4],
  mid: [5, 10],
  high: [11, 16],
  top: [17, 20],
}

/** SRD 5.2.1 magic items per character at each start tier. */
const allotment: Record<Tier, Record<MagicRarity, number>> = {
  start: { common: 0, uncommon: 0, rare: 0, very_rare: 0 },
  low: { common: 1, uncommon: 0, rare: 0, very_rare: 0 },
  mid: { common: 1, uncommon: 1, rare: 0, very_rare: 0 },
  high: { common: 2, uncommon: 3, rare: 1, very_rare: 0 },
  top: { common: 2, uncommon: 4, rare: 3, very_rare: 1 },
}

/** The rarest item a tier is expected to hold; D3 flags items two rarities above it. */
export const tierCeiling: Record<Tier, MagicRarity> = {
  start: 'common',
  low: 'common',
  mid: 'uncommon',
  high: 'rare',
  top: 'very_rare',
}

/** Magic items the party is due by the end of the tier: per character x magic factor x characters. */
export function magicDue(tier: Tier, charter: Pick<Charter, 'magic_factor'>, characters: number) {
  const due = {} as Record<MagicRarity, number>
  for (const rarity of magicRarities)
    due[rarity] = Math.round(allotment[tier][rarity] * charter.magic_factor * characters)
  return due
}

export const wealthPresets = [
  { key: 'poor', value: 0.5 },
  { key: 'standard', value: 1 },
  { key: 'rich', value: 2 },
  { key: 'hoard', value: 4 },
] as const
export const magicPresets = [
  { key: 'none', value: 0 },
  { key: 'low', value: 0.5 },
  { key: 'standard', value: 1 },
  { key: 'high', value: 2 },
  { key: 'veryHigh', value: 3 },
] as const

export type WealthPresetKey = (typeof wealthPresets)[number]['key'] | 'custom'
export type MagicPresetKey = (typeof magicPresets)[number]['key'] | 'custom'

export const wealthPreset = (factor: number): WealthPresetKey =>
  wealthPresets.find((preset) => preset.value === factor)?.key ?? 'custom'
export const magicPreset = (factor: number): MagicPresetKey =>
  magicPresets.find((preset) => preset.value === factor)?.key ?? 'custom'

export type CharterSummary = {
  wealth: WealthPresetKey | 'curve'
  wealthFactor: number
  magic: MagicPresetKey
  magicFactor: number
  priceIndex: number
}

/** What the charter line says, as keys and numbers the interface words. */
export function charterSummary(charter: CharterDraft): CharterSummary {
  return {
    wealth:
      charter.custom_curve && charter.custom_curve.length > 0
        ? 'curve'
        : wealthPreset(charter.wealth_factor),
    wealthFactor: charter.wealth_factor,
    magic: magicPreset(charter.magic_factor),
    magicFactor: charter.magic_factor,
    priceIndex: charter.price_index,
  }
}

/** The reference anchors the custom curve starts from when the DM turns it on. */
export const seedCurve = (charter: Pick<Charter, 'wealth_factor'>): CurveAnchor[] =>
  wealthAnchors.map((anchor) => ({
    level: anchor.level,
    gp: Math.round(anchor.gp * charter.wealth_factor),
  }))

export const sameCharter = (a: CharterDraft, b: CharterDraft) =>
  a.wealth_factor === b.wealth_factor &&
  a.magic_factor === b.magic_factor &&
  a.price_index === b.price_index &&
  a.tolerance === b.tolerance &&
  a.rewards_per_level === b.rewards_per_level &&
  JSON.stringify(a.custom_curve) === JSON.stringify(b.custom_curve)

const draftKeys = [
  'wealth_factor',
  'magic_factor',
  'price_index',
  'tolerance',
  'rewards_per_level',
  'custom_curve',
] as const

/**
 * Another screen saved first: the fresh charter, with only the fields the DM changed since the
 * sheet opened (`mine` against `base`) put back on top. What the other screen changed and the DM
 * did not touch stays as the other screen saved it.
 */
export function rebaseDraft(base: CharterDraft, mine: CharterDraft, fresh: CharterDraft) {
  const out: Record<string, unknown> = { ...fresh }
  for (const key of draftKeys)
    if (JSON.stringify(mine[key]) !== JSON.stringify(base[key])) out[key] = mine[key]
  return out as CharterDraft
}
