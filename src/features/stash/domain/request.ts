import type { StashReason } from './stash'

/**
 * A write and what is known of it. While it is `sent`, or `lost` (it left and no answer came), it
 * holds what was on screen when it was pressed: nothing there changes and nothing else is sent.
 */
export type Request<Action> = {
  action: Action
  id: string
  state: 'sent' | 'lost' | 'refused'
  /** It left once without an answer: until the server speaks, it may have been done. */
  doubt: boolean
  reason: StashReason | null
}

export const isHeld = (request: Request<unknown> | null) =>
  request !== null && request.state !== 'refused'

export const sent = <Action>(action: Action, id: string, doubt = false): Request<Action> => ({
  action,
  id,
  state: 'sent',
  doubt,
  reason: null,
})

/** After a failure. One that never left says nothing about the time it did. */
export function failed<Action>(
  request: Request<Action>,
  reason: StashReason,
  left: boolean,
): Request<Action> {
  const lost = reason === 'lost' || (!left && request.doubt)
  return lost
    ? { ...request, state: 'lost', doubt: true, reason: 'lost' }
    : { ...request, state: 'refused', doubt: false, reason }
}

/** Whether an error comes from PostgreSQL itself, which undid the write. Any other (no network, a
 * gateway, a lost connection of the database) leaves it unknown. */
export const isRefusal = (code: unknown) =>
  typeof code === 'string' && /^(PGRST[1-9]\d\d|(?!08|57P)[0-9A-Z]{5})$/.test(code)

/** The later of two states of the stash: a slow answer never takes back a newer one. */
export const latest = <State extends { revision: number }>(
  known: State | undefined,
  came: State,
) => (known && known.revision > came.revision ? known : came)
