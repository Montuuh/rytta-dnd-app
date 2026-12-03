import type { MagicRarity } from './curves'
import type { Charter, Definition, RarityKey, Snapshot } from './snapshot'

/** SRD 5.2.1 "Magic Item Rarities and Values" (p. 205), in gp. Artifacts are priceless. */
export const rarityValue: Record<Exclude<RarityKey, 'artifact'>, number> = {
  common: 100,
  uncommon: 400,
  rare: 4000,
  very_rare: 40_000,
  legendary: 200_000,
}

const order: RarityKey[] = ['common', 'uncommon', 'rare', 'very_rare', 'legendary', 'artifact']
export const rarityRank = (rarity: RarityKey) => order.indexOf(rarity)

/** SRD 5.2.1 "Rations": one day of food, 5 sp. */
export const rationGp = 0.5

const hasBonus = (definition: Definition) =>
  (definition.properties.attackBonus ?? 0) > 0 ||
  (definition.properties.damageBonus ?? 0) > 0 ||
  (definition.properties.acBonus ?? 0) > (definition.category === 'shield' ? 2 : 0)

/** A magic item: above common, or common with a power bonus. Everything else is mundane. */
export const isMagic = (definition: Definition) =>
  definition.rarity !== 'common' || hasBonus(definition)

export const isSpellScroll = (definition: Definition) =>
  /scroll|pergamino/i.test(`${definition.basic_key ?? ''} ${definition.name}`) &&
  definition.category === 'consumable'

/** Consumables cost half the permanent value, except spell scrolls. */
export const consumableFactor = (definition: Definition) =>
  definition.category === 'consumable' && !isSpellScroll(definition) ? 0.5 : 1

export type ReferenceSource = 'pack' | 'rarity' | 'priceless' | 'none'
export type Reference = {
  gp: number | null
  source: ReferenceSource
  /** For `rarity`: the rarity value and the base item added to it, in gp. */
  rarityGp?: number
  baseGp?: number
  baseName?: string
  consumable?: boolean
}

const near = (a: string | null | undefined, b: string | null | undefined) =>
  !a || !b || a.toLowerCase() === b.toLowerCase()

/** The mundane base of a magic weapon, armor or shield, when the pack's bases identify it. */
export function matchBase(definition: Definition, bases: Snapshot['pack_bases']) {
  if (!['weapon', 'armor', 'shield', 'ammo'].includes(definition.category)) return null
  const byKey = bases.find((base) => base.key === definition.basic_key)
  if (byKey) return byKey
  const candidates = bases.filter((base) => {
    if (base.category !== definition.category) return false
    const own = definition.properties
    const theirs = base.properties
    if (definition.category === 'weapon' || definition.category === 'ammo')
      return !!own.dice && own.dice === theirs.dice && near(own.damageType, theirs.damageType)
    if (definition.category === 'armor')
      return (
        own.base !== undefined && own.base === theirs.base && near(own.armorType, theirs.armorType)
      )
    return true
  })
  const costs = new Set(candidates.map((candidate) => candidate.cost_gp))
  return costs.size === 1 ? candidates[0]! : null
}

/**
 * One reference price per definition and where it came from: the pack price of a basic item
 * (times the price index), else the SRD value of its rarity (halved for a consumable, plus its
 * base item for magic weapons and armor), else none.
 */
export function referencePrice(
  definition: Definition,
  charter: Pick<Charter, 'price_index'>,
  bases: Snapshot['pack_bases'],
): Reference {
  const index = charter.price_index
  if (!isMagic(definition) && definition.pack && definition.pack.cost_gp > 0)
    return { gp: roundGp(definition.pack.cost_gp * index), source: 'pack' }
  if (!isMagic(definition)) return { gp: null, source: 'none' }
  if (definition.rarity === 'artifact') return { gp: null, source: 'priceless' }
  const consumable = definition.category === 'consumable' && !isSpellScroll(definition)
  const rarityGp = rarityValue[definition.rarity] * consumableFactor(definition)
  const base = matchBase(definition, bases)
  const baseGp = base && base.cost_gp > 0 ? roundGp(base.cost_gp * index) : 0
  return {
    gp: roundGp(rarityGp + baseGp),
    source: 'rarity',
    rarityGp,
    ...(baseGp > 0 ? { baseGp, baseName: base!.key } : {}),
    ...(consumable ? { consumable } : {}),
  }
}

const roundGp = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

/**
 * The band of prices a rarity may carry: geometric midpoints between neighbouring values on a
 * log scale (uncommon spans about 200 to 1,265 gp). The outer edges extend by the same ratio.
 */
export function rarityBand(rarity: Exclude<RarityKey, 'artifact'>, definition: Definition) {
  const values = [100, 400, 4000, 40_000, 200_000]
  const at = values.indexOf(rarityValue[rarity])
  const mid = (a: number, b: number) => Math.sqrt(a * b)
  const low =
    at === 0 ? values[0]! ** 2 / mid(values[0]!, values[1]!) : mid(values[at - 1]!, values[at]!)
  const high =
    at === values.length - 1
      ? values[at]! ** 2 / mid(values[at - 1]!, values[at]!)
      : mid(values[at]!, values[at + 1]!)
  const scale = consumableFactor(definition)
  return { low: low * scale, high: high * scale }
}

/** The rarity bands as one ruler: [rarity, low, high] ascending, for drawing. */
export function rarityBands() {
  const plain = { category: 'gear' } as Definition
  return (['common', 'uncommon', 'rare', 'very_rare', 'legendary'] as const).map((rarity) => ({
    rarity,
    ...rarityBand(rarity, plain),
  }))
}

/** SRD 5.2.1 rarity of plain bonuses (6.2), or null when the properties carry none. */
export function impliedRarity(definition: Definition): MagicRarity | 'legendary' | null {
  const own = definition.properties
  const clamp = (bonus: number) => Math.min(3, Math.max(1, Math.round(bonus)))
  if (definition.category === 'weapon' || definition.category === 'ammo') {
    const bonus = Math.max(own.attackBonus ?? 0, own.damageBonus ?? 0)
    return bonus > 0 ? (['uncommon', 'rare', 'very_rare'] as const)[clamp(bonus) - 1]! : null
  }
  if (definition.category === 'shield') {
    const bonus = (own.acBonus ?? 0) - 2
    return bonus > 0 ? (['uncommon', 'rare', 'very_rare'] as const)[clamp(bonus) - 1]! : null
  }
  if (definition.category === 'armor') {
    const bonus = own.acBonus ?? 0
    return bonus > 0 ? (['rare', 'very_rare', 'legendary'] as const)[clamp(bonus) - 1]! : null
  }
  return null
}

/** The bonus a definition carries, for the evidence line (+2). */
export function bonusOf(definition: Definition) {
  const own = definition.properties
  if (definition.category === 'shield') return Math.max(0, (own.acBonus ?? 0) - 2)
  if (definition.category === 'armor') return own.acBonus ?? 0
  return Math.max(own.attackBonus ?? 0, own.damageBonus ?? 0)
}
