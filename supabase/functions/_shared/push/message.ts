// RYT-264 (ADR 079): what travels to the phone for a claimed notice: the text, the screen it opens,
// the tag that makes the next notice take the place of the last, and the headers' topic. The route
// is made here, from ids the database gave, never from text; the worker and the page check it again.

import { base64urlEncode } from './encrypt.ts'
import { composeText } from './texts.ts'
import type { Claimed, NoticeKind, PushMessage } from './types.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** The message stays small: a phone on a poor line gets it first. */
export const MAX_MESSAGE_BYTES = 1000

/** Same kind of notice, same campaign: one notice on the phone, the newest. */
function tagFor(kind: NoticeKind, campaign: string): string {
  switch (kind) {
    case 'turn':
    case 'gift':
    case 'join':
    case 'shown':
      return `${kind}:${campaign}`
    case 'next':
    case 'remind_going':
    case 'remind_unanswered':
      return `next:${campaign}`
    case 'all_answered':
    case 'dropped_out':
      return `answers:${campaign}`
  }
}

function routeFor(claimed: Claimed): { path: string; stay: string[] } {
  const base = `/campaign/${claimed.campaign.id}`
  const facts = claimed.facts
  switch (facts.kind) {
    case 'turn': {
      const path = `${base}/${facts.module === 'tabletop' ? 'tabletop' : 'combat'}`
      return { path, stay: [`${base}/combat`, `${base}/tabletop`] }
    }
    case 'gift': {
      if (facts.stash) return { path: `${base}/inventory?view=stash`, stay: [] }
      if (!uuid.test(facts.character_id ?? '')) return { path: `${base}/inventory`, stay: [] }
      return { path: `${base}/inventory?character=${facts.character_id}`, stay: [] }
    }
    // It opens by itself wherever they are in the campaign: a touch never takes them elsewhere.
    case 'shown':
      return { path: `${base}/party`, stay: [`${base}/*`] }
    case 'next': {
      const path = facts.dm ? base : `${base}/party`
      return { path, stay: [path] }
    }
    case 'remind_going':
    case 'remind_unanswered': {
      const path = `${base}/party`
      return { path, stay: [path] }
    }
    case 'join':
    case 'all_answered':
    case 'dropped_out':
      return { path: base, stay: [base] }
  }
}

/** Apple shows every notice and counts one that shows nothing against the subscription. */
const apple = /^https:\/\/([a-z0-9-]+\.)+push\.apple\.com\//

/** The message of a claimed notice at the moment `now`. Throws when its facts cannot be read. */
export function buildMessage(claimed: Claimed, now: number): PushMessage {
  if (!uuid.test(claimed.campaign.id)) throw new Error('bad_campaign')
  const text = composeText(claimed, now)
  const tag = tagFor(claimed.kind, claimed.campaign.id)
  return {
    v: 1,
    title: text.title,
    body: text.body,
    lang: claimed.language === 'en' ? 'en' : 'es',
    tag,
    ...routeFor(claimed),
    renotify: claimed.kind === 'turn' || claimed.kind === 'shown',
    always: apple.test(claimed.endpoint),
  }
}

const encoder = new TextEncoder()

/** The JSON that is encrypted. A body that does not fit is cut; if the title is what is large, a plain "Rytta". */
export function encodeMessage(message: PushMessage): Uint8Array {
  const write = (value: PushMessage) => encoder.encode(JSON.stringify(value))
  let bytes = write(message)
  let letters = Array.from(message.body)
  while (bytes.length > MAX_MESSAGE_BYTES && letters.length > 0) {
    letters = letters.slice(0, Math.max(0, letters.length - 20))
    bytes = write({ ...message, body: letters.length > 0 ? `${letters.join('')}…` : '' })
  }
  return bytes.length > MAX_MESSAGE_BYTES ? write({ ...message, title: 'Rytta', body: '' }) : bytes
}

/**
 * RFC 8030 topic: at most 32 characters of the URL-safe alphabet, here the start of SHA-256 over the tag
 * and the subscription's own address. A push service sees a different value for each device, so it
 * cannot tell who sits at the same table; the visible tag, which the browser keeps, is not touched.
 */
export async function topicFor(tag: string, endpoint: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`${tag}\n${endpoint}`)),
  )
  return base64urlEncode(digest).slice(0, 32)
}
