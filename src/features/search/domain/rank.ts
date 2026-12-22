import {
  scoreText,
  searchKey,
  sharesWord,
  textKey,
  textMentions,
  textQuery,
  textTiers,
  type TextKey,
  type TextQuery,
} from '@/shared/lib/text-search'
import { searchKinds, type SearchDoc, type SearchKind, type SearchRole } from './types'

export const groupRows = 3

/** What the last answer to the same query showed, so a kind that arrives late moves nothing. */
export type SearchHeld = { query: string; best: string | null; kinds: readonly SearchKind[] }

export type RankOptions = {
  role: SearchRole
  /** Kinds whose group the reader opened in full. */
  expanded?: ReadonlySet<SearchKind>
  /** Kinds still loading. */
  pending?: readonly SearchKind[]
  /** `held` of the previous result; ignored once the query changes. */
  held?: SearchHeld | null
}

export type SearchGroup<D extends SearchDoc> = {
  kind: SearchKind
  rows: D[]
  /** Everything of this kind that matches, the best match aside. */
  total: number
}

export type SearchResult<D extends SearchDoc> = {
  /** `waiting` is not `none`: something is still loading and may match. */
  state: 'idle' | 'found' | 'waiting' | 'none'
  best: D | null
  groups: SearchGroup<D>[]
  /** Results in all, best match and folded rows included: what the announcement says. */
  found: number
  pending: SearchKind[]
  held: SearchHeld | null
}

const weights = { name: 1.2, also: 0.9, words: 0.8 } as const
/** A mention in a text or a shared word is a guess, not an answer: it never becomes the best. */
const answerFloor = 15

/** Kinds only the DM has; whatever a caller passes, they never answer a Player. */
const dmKinds: ReadonlySet<SearchKind> = new Set(['creature', 'store'])
const servedTo = (role: SearchRole, kind: SearchKind) => role === 'dm' || !dmKinds.has(kind)

type DocKeys = { name: TextKey; also: TextKey[]; words: TextKey | null; text: string }
const docKeys = new WeakMap<SearchDoc, DocKeys>()

/** Folding is the slow part, so it happens once per document and not on every key. */
function keysOf(doc: SearchDoc): DocKeys {
  const known = docKeys.get(doc)
  if (known) return known
  const keys: DocKeys = {
    name: textKey(doc.name),
    also: doc.also.map(textKey),
    // With the name, so "nueva monstruo" finds an action by a word of each.
    words: doc.words ? textKey(`${doc.name} ${doc.words}`) : null,
    text: doc.text ? searchKey([doc.name, ...doc.also, doc.text].join(' ')) : '',
  }
  docKeys.set(doc, keys)
  return keys
}

function scoreDoc(query: TextQuery, doc: SearchDoc): number {
  const { name, also, words, text } = keysOf(doc)
  // One letter only starts a name; anywhere else it would match nearly everything.
  if (query.key.length === 1)
    return name.key.startsWith(query.key) ? scoreText(query, name, weights.name) : 0
  let best = scoreText(query, name, weights.name)
  for (const key of also) best = Math.max(best, scoreText(query, key, weights.also))
  if (words) best = Math.max(best, scoreText(query, words, weights.words))
  if (best > 0) return best
  if (textMentions(query, text)) return textTiers.body
  if (sharesWord(query, name) || also.some((key) => sharesWord(query, key)))
    return textTiers.someWord * weights.name
  return 0
}

/** Equal answers: rules and the reader's own items first; for the DM, the place typed by name. */
const tieOrder = (role: SearchRole) => {
  const order: SearchKind[] = ['rule', 'item']
  if (role === 'dm') order.unshift('go')
  for (const kind of searchKinds) if (!order.includes(kind)) order.push(kind)
  return new Map(order.map((kind, at) => [kind, at]))
}
const ties = { player: tieOrder('player'), dm: tieOrder('dm') }

const settled = (doc: SearchDoc) =>
  doc.mark === 'done' || doc.mark === 'closed' || doc.mark === 'archived' ? 1 : 0
const docId = (doc: SearchDoc) => `${doc.kind}:${doc.id}`

/**
 * RYT-257: the best match and short groups by kind for what the reader typed. Documents come from
 * what the server already sent this reader; as a second guard, a hidden one or a DM kind is
 * dropped here for a Player before anything is counted.
 */
export function rankSearch<D extends SearchDoc>(
  docs: readonly D[],
  rawQuery: string,
  options: RankOptions,
): SearchResult<D> {
  const { role } = options
  const pending = (options.pending ?? []).filter((kind) => servedTo(role, kind))
  const query = textQuery(rawQuery)
  if (!query.key) return { state: 'idle', best: null, groups: [], found: 0, pending, held: null }

  type Hit = { doc: D; score: number }
  const byKind = new Map<SearchKind, Hit[]>()
  const hits: Hit[] = []
  for (const doc of docs) {
    if (!servedTo(role, doc.kind) || (role === 'player' && doc.mark === 'hidden')) continue
    const score = scoreDoc(query, doc)
    if (score === 0) continue
    const hit = { doc, score }
    hits.push(hit)
    const group = byKind.get(doc.kind)
    if (group) group.push(hit)
    else byKind.set(doc.kind, [hit])
  }

  // "relámpago" asks for a spell with that name before the kind of damage. The two change places and
  // nothing else does: whatever ranked with the damage still ranks above both.
  const topOf = (sort: SearchDoc['sort']) =>
    Math.max(0, ...hits.filter(({ doc }) => doc.sort === sort).map(({ score }) => score))
  const [spell, damage] = [topOf('spell'), topOf('damage')]
  if (spell >= answerFloor && damage >= spell)
    for (const hit of hits)
      if (hit.doc.sort === 'damage') hit.score -= 0.2
      else if (hit.doc.sort === 'spell' && hit.score >= answerFloor)
        hit.score += damage - spell - 0.1

  const byName = (a: D, b: D) => {
    const [one, other] = [keysOf(a).name.key, keysOf(b).name.key]
    if (one !== other) return one < other ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }
  const tie = ties[role]
  const better = (a: Hit, b: Hit) =>
    b.score - a.score ||
    settled(a.doc) - settled(b.doc) ||
    tie.get(a.doc.kind)! - tie.get(b.doc.kind)! ||
    byName(a.doc, b.doc)

  // The same query again: something arrived or left. What is on screen keeps its place.
  const held =
    options.held?.query === query.key && options.held.kinds.length + (options.held.best ? 1 : 0) > 0
      ? options.held
      : null
  const kept = held?.best ? hits.find((hit) => docId(hit.doc) === held.best) : undefined
  const guessing = held && !held.best && held.kinds.some((kind) => byKind.has(kind))
  let best = kept
  // One letter is not a question yet.
  if (!best && !guessing && query.key.length > 1)
    for (const hit of hits)
      if (hit.score >= answerFloor && (!best || better(hit, best) < 0)) best = hit

  const shown = (held?.kinds ?? []).filter((kind) => byKind.has(kind))
  const kinds = [...shown, ...searchKinds.filter((kind) => !shown.includes(kind))]
  const groups: SearchGroup<D>[] = []
  for (const kind of kinds) {
    const rest = (byKind.get(kind) ?? []).filter((hit) => hit !== best)
    if (rest.length === 0) continue
    rest.sort(
      (a, b) => settled(a.doc) - settled(b.doc) || b.score - a.score || byName(a.doc, b.doc),
    )
    groups.push({
      kind,
      rows: (options.expanded?.has(kind) ? rest : rest.slice(0, groupRows)).map((hit) => hit.doc),
      total: rest.length,
    })
  }

  return {
    state: hits.length > 0 ? 'found' : pending.length > 0 ? 'waiting' : 'none',
    best: best?.doc ?? null,
    groups,
    found: hits.length,
    pending,
    held: {
      query: query.key,
      best: best ? docId(best.doc) : null,
      kinds: groups.map((group) => group.kind),
    },
  }
}
