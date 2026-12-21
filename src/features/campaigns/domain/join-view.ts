import { JOIN_ALPHABET, JOIN_CODE_LENGTH, normalizeJoinCode } from './join-code'
import type { JoinReason, JoinRequestStatus, JoinStatus } from './join-status'

/**
 * RYT-245: what a Player types or pastes into the six code boxes, kept to the code itself. A
 * pasted table link (`…/unirse/K7M2QX`) gives its code; spaces, hyphens and look-alike or
 * foreign characters are dropped; at most six characters, upper case.
 */
export function codeFromInput(input: string): string {
  const fromLink = /\/unirse\/([^/?#\s]+)/i.exec(input)?.[1]
  let text = fromLink ?? input
  try {
    text = decodeURIComponent(text)
  } catch {
    /* A stray % stays as typed and is dropped below. */
  }
  return [...normalizeJoinCode(text)]
    .filter((char) => JOIN_ALPHABET.includes(char))
    .join('')
    .slice(0, JOIN_CODE_LENGTH)
}

/** Every screen of the join page; each one has a single next action. */
export type JoinScreen =
  | 'loading'
  | 'offline'
  | 'confirm'
  | 'invited'
  | 'waiting'
  | 'member'
  | 'accepted'
  | 'refused'
  | 'lapsed'
  | 'withdrawn'
  | 'full'
  | 'unknown'
  | 'too-many-attempts'
  | 'forbidden'
  | 'error'

export interface JoinScreenInput {
  /** The preview of the code: still loading (`paused` while offline), failed, or its status. */
  preview:
    | { state: 'pending'; paused: boolean }
    | { state: 'error'; reason: JoinReason }
    | { state: 'success'; status: JoinStatus }
  /** What "Unirme a la mesa" answered, once pressed. */
  outcome: JoinStatus | null
  /** The state of the viewer's own request while it waits, from `my_join_requests`. */
  request: JoinRequestStatus | null
}

/**
 * Which screen a join link shows. A decision on the request wins over everything, then the answer
 * to "Unirme a la mesa", then the preview of the code.
 */
export function joinScreen({ preview, outcome, request }: JoinScreenInput): JoinScreen {
  const waiting =
    outcome === 'pending' ||
    (outcome === null && preview.state === 'success' && preview.status === 'pending')
  if (waiting && request && request !== 'pending') return request
  if (outcome === 'pending') return 'waiting'
  if (outcome === 'member') return 'member'
  if (outcome === 'refused' || outcome === 'full' || outcome === 'unknown') return outcome
  if (outcome === 'open' || outcome === 'invited') return 'confirm'
  if (preview.state === 'pending') return preview.paused ? 'offline' : 'loading'
  if (preview.state === 'error') {
    if (preview.reason === 'too-many-attempts') return 'too-many-attempts'
    if (preview.reason === 'forbidden') return 'forbidden'
    if (preview.reason === 'offline') return 'offline'
    if (preview.reason === 'invalid-code') return 'unknown'
    return 'error'
  }
  switch (preview.status) {
    case 'open':
      return 'confirm'
    case 'invited':
      return 'invited'
    case 'pending':
      return 'waiting'
    default:
      return preview.status
  }
}

/**
 * Who is already at the table, for "Enric, Marta e Iván ya están dentro": the DMs first, then the
 * named Players, and how many more there are beyond the names the server shares.
 */
export function joinPeople(
  dmNames: readonly string[],
  memberNames: readonly string[],
  count: number,
) {
  const names = [...dmNames, ...memberNames]
  return { names, more: Math.max(0, count - names.length) }
}

/** One or two letters for a round face: the first letters of the first two words. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.slice(0, 2).map((word) => [...word][0] ?? '')
  return letters.join('').toLocaleUpperCase() || '?'
}
