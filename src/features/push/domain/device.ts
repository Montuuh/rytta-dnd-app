import { z } from 'zod'
import type { NoticeSwitch } from '@/shared/api/push-functions'

/** In the order Ajustes draws them. */
export const noticeSwitches = [
  'turn',
  'gift',
  'show',
  'next',
  'join',
] as const satisfies NoticeSwitch[]

const switchesSchema = z.object({
  turn: z.boolean(),
  gift: z.boolean(),
  // A mark left by a release without this switch, or a server without it, is still a device.
  show: z.boolean().default(false),
  next: z.boolean(),
  join: z.boolean(),
})
export const deviceSchema = z.object({
  id: z.uuid(),
  switches: switchesSchema,
  muted_until: z.iso.datetime({ offset: true }).nullable(),
})
export const configSchema = z.object({ open: z.boolean(), public_key: z.string().nullable() })

/** What this browser remembers of its own notices, per account: enough to ask for them again. */
export const markSchema = z.object({ id: z.uuid(), switches: switchesSchema })
export type PushMark = z.infer<typeof markSchema>

export type PushReason =
  /** Not open for this account. */
  | 'closed'
  /** The device is already gone. */
  | 'unknown'
  /** The server does not take this subscription: other keys, or another signing key. */
  | 'subscription'
  /** A push service the server does not send to. */
  | 'service'
  /** The worker that runs cannot show a notice. */
  | 'worker'
  | 'unavailable'

export class PushError extends Error {
  readonly reason: PushReason
  constructor(reason: PushReason) {
    super(reason)
    this.reason = reason
  }
}

export function pushReason(message: string): PushReason {
  if (message.includes('Closed')) return 'closed'
  if (message.includes('Unknown device')) return 'unknown'
  if (message.includes('Invalid subscription')) return 'subscription'
  if (message.includes('Unsupported push service')) return 'service'
  return 'unavailable'
}

/** iPadOS presents itself as a Mac; a Mac has no touch points. */
export function appleDevice(browser: {
  userAgent: string
  maxTouchPoints: number
  standalone: boolean
}): 'browser' | 'installed' | null {
  const apple =
    /iPhone|iPad|iPod/.test(browser.userAgent) ||
    (/Macintosh/.test(browser.userAgent) && browser.maxTouchPoints > 1)
  if (!apple) return null
  return browser.standalone ? 'installed' : 'browser'
}

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  let text = ''
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte)
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(raw, (letter) => letter.charCodeAt(0))
}
