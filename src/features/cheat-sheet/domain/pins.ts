import { z } from 'zod'
import type { CheatPin, CheatPinKind } from '@/shared/api/cheat-functions'

export const pinKinds = ['rule', 'creature', 'item'] as const satisfies readonly CheatPinKind[]
export const mostPins = 40

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
/** The patterns of the database: what it would refuse is never offered. */
const shapes: Record<CheatPinKind, RegExp> = {
  rule: /^[a-z]+[.][a-z0-9-]{1,100}$/,
  creature: new RegExp(`^(srd:[a-z0-9-]{1,100}|hb:${uuid})$`),
  item: new RegExp(`^${uuid}$`),
}

const pinSchema = z.object({ kind: z.enum(pinKinds), ref: z.string(), name: z.string() })
/** A pin that does not read is left out alone: the paper beside it is worth more. */
export const pinsSchema = z.array(z.unknown()).transform((rows) =>
  rows.flatMap((row): CheatPin[] => {
    const pin = pinSchema.safeParse(row)
    return pin.success ? [pin.data] : []
  }),
)

/** The pin as the database takes it, or null for what cannot be pinned. */
export function pinOf(kind: CheatPinKind, ref: string, name: string): CheatPin | null {
  const line = [
    ...name
      .replace(/\p{Cc}/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
  return shapes[kind].test(ref) && line.length > 0
    ? { kind, ref, name: line.slice(0, 120).join('') }
    : null
}

export const pinKey = ({ kind, ref }: Pick<CheatPin, 'kind' | 'ref'>) => `${kind}:${ref}`
export const samePin = (a: Pick<CheatPin, 'kind' | 'ref'>, b: Pick<CheatPin, 'kind' | 'ref'>) =>
  a.kind === b.kind && a.ref === b.ref

export function withPin(pins: readonly CheatPin[], pin: CheatPin, pinned: boolean): CheatPin[] {
  if (!pinned) return pins.filter((one) => !samePin(one, pin))
  return pins.some((one) => samePin(one, pin)) ? [...pins] : [...pins, pin]
}

/** A creature with the key it has now; a campaign version also answers to the official one. */
type Named = { key: string; srdId?: string | null }
export const creatureOf = <Creature extends Named>(
  creatures: readonly Creature[],
  ref: string,
): Creature | undefined =>
  creatures.find(({ key }) => key === ref) ??
  creatures.find(({ srdId }) => srdId && `srd:${srdId}` === ref)

export type PinRow = { pin: CheatPin; pinned: boolean }
/**
 * The rows of the leaf while it is read: each stays where it was, one just taken away included,
 * so that nothing moves under the finger and "Deshacer" is where the pin was.
 */
export function pinRows(
  shown: readonly CheatPin[],
  pins: readonly CheatPin[],
  taken: ReadonlySet<string>,
): PinRow[] {
  const now = new Map(pins.map((pin) => [pinKey(pin), pin]))
  const rows = shown.flatMap((pin): PinRow[] => {
    const still = now.get(pinKey(pin))
    if (still) return [{ pin: still, pinned: true }]
    return taken.has(pinKey(pin)) ? [{ pin, pinned: false }] : []
  })
  const placed = new Set(rows.map(({ pin }) => pinKey(pin)))
  return [
    ...rows,
    ...pins.filter((pin) => !placed.has(pinKey(pin))).map((pin) => ({ pin, pinned: true })),
  ]
}
