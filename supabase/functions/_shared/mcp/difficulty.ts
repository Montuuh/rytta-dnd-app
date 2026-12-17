// RYT-235 (ADR 067, decision 2): Rytta computes encounter difficulty, not the AI. The same SRD 5.2.1
// tables as the app's encounter builder (src/features/combat/domain/difficulty.ts and
// src/features/bestiary/domain/stats.ts, CC-BY-4.0); a unit test keeps them identical.

/** SRD 5.2.1 "XP Budget per Character": Low, Moderate and High for levels 1–20. */
export const budgetPerCharacter: readonly (readonly [number, number, number])[] = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000],
]

/** SRD 5.2.1 "Experience Points by Challenge Rating". */
export const xpByCr: Record<string, number> = {
  '0': 10,
  '1/8': 25,
  '1/4': 50,
  '1/2': 100,
  '1': 200,
  '2': 450,
  '3': 700,
  '4': 1100,
  '5': 1800,
  '6': 2300,
  '7': 2900,
  '8': 3900,
  '9': 5000,
  '10': 5900,
  '11': 7200,
  '12': 8400,
  '13': 10000,
  '14': 11500,
  '15': 13000,
  '16': 15000,
  '17': 18000,
  '18': 20000,
  '19': 22000,
  '20': 25000,
  '21': 33000,
  '22': 41000,
  '23': 50000,
  '24': 62000,
  '25': 75000,
  '26': 90000,
  '27': 105000,
  '28': 120000,
  '29': 135000,
  '30': 155000,
}

export interface Assessment {
  party_levels: number[]
  budget: { low: number; moderate: number; high: number }
  xp: number
  difficulty: 'none' | 'low' | 'moderate' | 'high' | 'above_high'
  /** XP still free in the band, or over the High budget when negative. */
  room: number
  unrated: string[]
}

/** The party's budget and the band the creatures' XP lands in (allies never count). */
export function assess(
  levels: readonly number[],
  creatures: readonly { cr: string | null; count: number; name?: string }[],
): Assessment {
  const budget = levels.reduce(
    (sum, level) => {
      const [low, moderate, high] =
        budgetPerCharacter[Math.max(1, Math.min(20, Math.trunc(level) || 1)) - 1]!
      return { low: sum.low + low, moderate: sum.moderate + moderate, high: sum.high + high }
    },
    { low: 0, moderate: 0, high: 0 },
  )
  let xp = 0
  const unrated: string[] = []
  for (const creature of creatures) {
    const each = creature.cr === null ? undefined : xpByCr[creature.cr.trim()]
    if (each === undefined) unrated.push(creature.name ?? String(creature.cr))
    else xp += each * Math.max(0, Math.trunc(creature.count))
  }
  const difficulty =
    xp <= 0
      ? 'none'
      : xp <= budget.low
        ? 'low'
        : xp <= budget.moderate
          ? 'moderate'
          : xp <= budget.high
            ? 'high'
            : 'above_high'
  const room =
    difficulty === 'none'
      ? budget.low
      : difficulty === 'above_high'
        ? budget.high - xp
        : budget[difficulty] - xp
  return { party_levels: [...levels], budget, xp, difficulty, room, unrated }
}
