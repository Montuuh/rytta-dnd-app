import { toCents } from './pricing'

/** The highest price a shop listing holds (gp). */
export const MAX_LISTING_PRICE = 100000000

/**
 * A listing price under the active market events, as the server computes it
 * (`private.market_price`): base × Π(1 + percent / 100) in exact arithmetic, rounded half up to
 * the copper once (`private.price_round`), at most {@link MAX_LISTING_PRICE}. Events stack by
 * multiplying: +50 % and +20 % make ×1.8. Percents are whole numbers from −75 to 300.
 */
export function priceUnderEvents(base: number, percents: number[]): number {
  let numerator = BigInt(Math.max(0, toCents(base)))
  let denominator = 1n
  for (const percent of percents) {
    if (!Number.isInteger(percent) || percent < -100) throw new RangeError('Invalid percent')
    numerator *= BigInt(100 + percent)
    denominator *= 100n
  }
  const cents = (2n * numerator + denominator) / (2n * denominator)
  return Math.min(Number(cents) / 100, MAX_LISTING_PRICE)
}
