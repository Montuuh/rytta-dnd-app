/**
 * RYT-192 to RYT-195: the server function's refusals in the Forge's own words. Codes it never
 * sends, and the browser's own failures, read as "not answering now".
 */
const codes = [
  'unauthorized',
  'forbidden',
  'ai_disabled',
  'ai_unconfigured',
  'ai_rate',
  'ai_budget',
  'network',
  'bad_output',
  'too_long',
  'refused',
  'invalid_request',
  'unavailable',
] as const
type Code = (typeof codes)[number]

export const aiErrorKey = (code: string): `aiForge.error.${Code}` =>
  `aiForge.error.${(codes as readonly string[]).includes(code) ? (code as Code) : 'unavailable'}`
