/**
 * RYT-245: the table code a DM shows and a Player types or scans. Six characters from an alphabet
 * without the look-alikes 0 O 1 I L U, shown as `K7M 2QX`. The server owns validity; this only
 * keeps what the person types or pastes in the shape the server accepts.
 */
export const JOIN_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
export const JOIN_CODE_LENGTH = 6

const joinCodePattern = new RegExp(`^[${JOIN_ALPHABET}]{${JOIN_CODE_LENGTH}}$`)

/** Upper case without spaces or hyphens, as the server normalises it. */
export function normalizeJoinCode(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase()
}

/** Whether the input, once normalised, is a complete code of the alphabet. */
export function isJoinCode(input: string): boolean {
  return joinCodePattern.test(normalizeJoinCode(input))
}

/** `K7M 2QX`: three and three. A partial code is spaced the same way while it is typed. */
export function formatJoinCode(input: string): string {
  const code = normalizeJoinCode(input)
  return code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
}
