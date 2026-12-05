/** Money adds up in copper so decimal gold never drifts (0.1 + 0.2 stays 0.3). */
export const toCents = (gp: number) => Math.round(gp * 100)

/**
 * A purchase price as the server computes it (`private.modified_price`): integer copper,
 * rounded half up (1.13 gp at +50 % is 1.70 gp). What a Player pays is still the server's own price.
 */
export const modifiedPrice = (base: number, percent: number) =>
  Math.max(0, Math.floor((toCents(base) * (100 + percent) + 50) / 100) / 100)

/**
 * A resale quote as the server computes it (`private.resale_price`): the shop's resale percent
 * of the base, truncated to the copper. The base is that shop's own listing price, else the
 * item's value; no character modifier applies.
 */
export const resalePrice = (base: number, percent: number) =>
  Math.max(0, Math.floor((toCents(base) * percent) / 100) / 100)
