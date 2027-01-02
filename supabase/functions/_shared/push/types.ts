// RYT-264 (ADR 079): the contract between the database, the sender and the service worker. Types
// only: Node (tests, the browser build) and Deno import this file without running anything.

export type Language = 'es' | 'en'

/** What the sender did with one claimed notice. */
export type Outcome = 'sent' | 'gone' | 'retry' | 'refused' | 'bad'

/** Facts by kind, made by `private.push_facts` and read by `texts.ts`. */
export type Facts =
  | { kind: 'turn'; character: string; module: 'combat' | 'tabletop' }
  /** With `stash` the gift is the group's, not a character's: `character_id` is null. With `reveal` nothing was given:
   * something that the character carries was found out. */
  | { kind: 'gift'; character_id: string | null; stash?: true; reveal?: true }
  | { kind: 'join' }
  /** RYT-266: the DM shows something. Who, by username; never what it is nor that it is for one. */
  | { kind: 'shown'; by: string | null }
  | {
      kind: 'next'
      change: 'new' | 'day' | 'hour' | 'place' | 'removed'
      starts_at: string
      time_zone: string
      dm: boolean
    }
  | { kind: 'remind_going' | 'remind_unanswered'; starts_at: string; time_zone: string }
  | { kind: 'all_answered'; going: number; total: number; starts_at: string; time_zone: string }
  | { kind: 'dropped_out'; name: string; left: string[]; more: number }

export type NoticeKind = Facts['kind']

/** One row leased by `push_claim`, with everything needed to send it. */
export type Claimed = {
  id: string
  endpoint: string
  p256dh: string
  auth: string
  language: Language
  kind: NoticeKind
  campaign: { id: string; name: string; several: boolean }
  facts: Facts
  /** Seconds the push service may keep it, > 0. */
  ttl: number
}

export type Settlement = { id: string; outcome: Outcome; retryAfter?: number }

/** The sender's signing pair: `publicKey` is the 65-byte point in base64url, 87 characters. */
export type VapidKeys = { publicKey: string; privateJwk: JsonWebKey }

export type SenderDeps = {
  /** null: wrong token. */
  claim(): Promise<Claimed[] | null>
  settle(results: Settlement[]): Promise<void>
  keys(): Promise<VapidKeys | null>
  /** First writer wins: answers the stored pair, which may not be the one given. */
  store(keys: VapidKeys): Promise<VapidKeys>
  fetch: typeof fetch
  now(): number
  /** Counts only: never an address, name, campaign or text. */
  log(line: { sent: number; gone: number; retry: number; refused: number; bad: number }): void
}

/** What travels encrypted. Under 1 KB; anything the worker does not recognise falls back to "Rytta". */
export type PushMessage = {
  v: 1
  title: string
  body: string
  lang: Language
  tag: string
  /** App route without the base: /campaign/<id>/combat */
  path: string
  /** A window already on one of these is only brought to the front. */
  stay: string[]
  renotify: boolean
  always: boolean
}
