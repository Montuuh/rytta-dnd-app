/** The minus of every number on screen (U+2212). Screen readers say it as "menos" or "minus"; the
 * hyphen is usually skipped. Values sent, typed or parsed keep the plain hyphen. */
export const MINUS = '\u2212'

/** A number or a formatted number that may be negative, with the true minus. */
export const withMinus = (value: number | string) => String(value).replace(/^-/, MINUS)

/** A bonus: `+3`, `+0`, `−1`. */
export const signed = (value: number) => (value < 0 ? `${MINUS}${-value}` : `+${value}`)

/** A bonus whose size `write` puts in a unit: `+3 m`, `−1,5 m`. */
export const signedWith = (value: number, write: (size: number) => string) =>
  `${value < 0 ? MINUS : '+'}${write(Math.abs(value))}`

/** A change, where none has no sign: `+3`, `0`, `−1`. */
export const signedChange = (value: number) => (value === 0 ? '0' : signed(value))

/** A term of a sum: `+ 3`, `− 1`. */
export const signedTerm = (value: number) => (value < 0 ? `${MINUS} ${-value}` : `+ ${value}`)
