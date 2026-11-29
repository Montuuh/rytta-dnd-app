/**
 * RYT-188: the Tarot Master's hand (Rytta Homebrew pack). The sheet keeps the cards the player
 * holds, the major arcana drawn after the last long rest and the class counters in
 * `character_vitals.tracker_uses` under `tarot-` keys: a short rest keeps them except the
 * reservoir and Scry, a long rest clears them (`private.rest_effect`). Card texts are entries of
 * the pack (`feature.<ref>--tarot-master-card-<suit>-<rank>`, `…-major-<key>`).
 */
export const tarotSuits = ['strength', 'intelligence', 'wisdom', 'charisma'] as const
export type TarotSuit = (typeof tarotSuits)[number]
export const tarotRanks = [
  'ace',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'page',
  'knight',
  'queen',
  'king',
] as const
export type TarotRank = (typeof tarotRanks)[number]
/** The 22 major arcana, 0 (The Fool) to 21 (The World). */
export const majorArcana = [
  'the-fool',
  'the-magician',
  'the-high-priestess',
  'the-empress',
  'the-emperor',
  'the-hierophant',
  'the-lovers',
  'the-chariot',
  'strength',
  'the-hermit',
  'the-wheel-of-fortune',
  'justice',
  'the-hanged-man',
  'death',
  'temperance',
  'the-devil',
  'the-tower',
  'the-star',
  'the-moon',
  'the-sun',
  'judgment',
  'the-world',
] as const
export type MajorArcana = (typeof majorArcana)[number]
export type TarotCard = { suit: TarotSuit; rank: TarotRank }

const classPattern = /^([0-9a-f]{8})--tarot-master$/
/** The pack reference of a Tarot Master's class, or null for any other class. */
export const tarotPackRef = (classKey: string | null | undefined) =>
  classKey ? (classPattern.exec(classKey)?.[1] ?? null) : null
/** The suit a Tarot Master chose (its subclass `<ref>--<suit>-suit`), or null. */
export function tarotSuitOf(subclassKey: string | null | undefined): TarotSuit | null {
  const suit = /--(strength|intelligence|wisdom|charisma)-suit$/.exec(subclassKey ?? '')?.[1]
  return (suit as TarotSuit | undefined) ?? null
}

export const cardEntryId = (ref: string, card: TarotCard) =>
  `feature.${ref}--tarot-master-card-${card.suit}-${card.rank}`
export const majorEntryId = (ref: string, major: MajorArcana) =>
  `feature.${ref}--tarot-master-major-${major}`
export const majorNumber = (major: MajorArcana) => majorArcana.indexOf(major)
const roman = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
export function romanNumeral(value: number) {
  if (value <= 10) return roman[value]!
  return `${value >= 20 ? 'XX' : 'X'}${roman[value % 10] === '0' ? '' : roman[value % 10]}`
}

export const handKey = (card: TarotCard) => `tarot-hand-${card.suit}-${card.rank}`
export const majorKey = (major: MajorArcana) => `tarot-major-${major}`
export const counterKeys = {
  reservoir: 'tarot-reservoir',
  forcedShuffle: 'tarot-forced-shuffle',
  redraw: 'tarot-redraw',
  scry: 'tarot-scry',
} as const
export type TarotCounter = keyof typeof counterKeys
type Uses = Record<string, number>

/** The cards in hand, in deck order. */
export function handOf(uses: Uses): TarotCard[] {
  return tarotSuits.flatMap((suit) =>
    tarotRanks
      .filter((rank) => (uses[handKey({ suit, rank })] ?? 0) > 0)
      .map((rank) => ({ suit, rank })),
  )
}
export const sameCard = (a: TarotCard, b: TarotCard) => a.suit === b.suit && a.rank === b.rank

export function withCards(uses: Uses, cards: readonly TarotCard[], held: boolean): Uses {
  const next = { ...uses }
  for (const card of cards) {
    if (held) next[handKey(card)] = 1
    else delete next[handKey(card)]
  }
  return next
}

/** Major arcana drawn since the last long rest: 1 in hand, 2 activated. */
export function majorsOf(uses: Uses) {
  return majorArcana
    .filter((major) => (uses[majorKey(major)] ?? 0) > 0)
    .map((major) => ({ major, used: uses[majorKey(major)] === 2 }))
}

/**
 * Rytta rule (owner, 2026-11-29): after a long rest the Tarot Master draws major arcana at random
 * (two, three from 15th level) instead of choosing one. `random` returns [0, 1).
 */
export function drawMajors(uses: Uses, count: number, random: () => number): Uses {
  const pool: MajorArcana[] = [...majorArcana]
  const next = { ...uses }
  for (const major of majorArcana) delete next[majorKey(major)]
  for (let drawn = 0; drawn < count && pool.length > 0; drawn++) {
    const [major] = pool.splice(Math.floor(random() * pool.length), 1)
    next[majorKey(major!)] = 1
  }
  return next
}

export function setMajorUsed(uses: Uses, major: MajorArcana, used: boolean): Uses {
  return { ...uses, [majorKey(major)]: used ? 2 : 1 }
}

export function setCounter(uses: Uses, counter: TarotCounter, value: number): Uses {
  const next = { ...uses }
  if (value > 0) next[counterKeys[counter]] = value
  else delete next[counterKeys[counter]]
  return next
}

/** What the class grants at a level: limits and uses (0 when the feature is not reached yet). */
export function tarotLimits(level: number, suit: TarotSuit | null, wisdomModifier: number) {
  const wisdomUses = Math.max(1, wisdomModifier)
  return {
    handLimit: suit === 'charisma' && level >= 10 ? level * 2 : level,
    majorDraws: level >= 15 ? 3 : level >= 2 ? 2 : 0,
    majorUses: level >= 15 ? 2 : level >= 2 ? 1 : 0,
    reservoir: level >= 7 ? Math.floor(level / 2) : 0,
    forcedShuffle: level >= 9 ? wisdomUses : 0,
    redraw: level >= 11 ? wisdomUses : 0,
    scry: suit === 'wisdom' && level >= 10 ? wisdomUses : 0,
    playsPerAction: level >= 18 ? 3 : level >= 5 ? 2 : 1,
  }
}
export type TarotLimits = ReturnType<typeof tarotLimits>

/** Burn: damage of the burned cards and the cards drawn after (half, rounded down). */
export function burnOutcome(cards: number, level: number) {
  const efficient = level >= 13
  return {
    damage: cards > 0 ? `${cards * (efficient ? 2 : 1)}d4+${cards * (efficient ? 2 : 1)}` : null,
    rollBonus: cards * (efficient ? 3 : 2),
    draw: Math.floor(cards / 2),
  }
}
