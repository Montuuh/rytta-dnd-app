import { formatNumber } from '../format'

/** A whole-number amount in prose: grouped with a plain no-break space, so "1 721" reads as one figure. */
export const amount = (value: number, language: string) =>
  formatNumber(Math.round(value), language, 0).replace(/\u202f/g, '\u00a0')
