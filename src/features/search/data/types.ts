import type { AnswerContext } from '../domain/answer'
import type { IdleFacts } from '../domain/idle'
import type { SearchEntry, SearchKind, SearchRole } from '../domain/types'

/**
 * `refused` is silent: the server said this reader may not have the kind, so it has no documents
 * and nothing is said about it. `error` offers `retry`; `docs` may still hold what loaded before.
 */
export type SearchSourceStatus = 'ready' | 'loading' | 'error' | 'refused'

export type SearchKindSource = {
  kind: SearchKind
  docs: readonly SearchEntry[]
  status: SearchSourceStatus
  retry: () => void
}

export type UseSearchDocsOptions = {
  /** Nothing is requested, and no document is built, until the search opens. */
  open: boolean
  /** What is typed so far. Every kind loads on opening, so nothing depends on it yet. */
  query: string
}

export type SearchDocs = {
  /** Who the results are for: the DM in Player view searches as `player`. */
  role: SearchRole
  /** Only the kinds this reader has here, in the fixed order. A kind left out does not exist. */
  sources: readonly SearchKindSource[]
  /** Every document of `sources`, for `rankSearch`. Stable while nothing changes. */
  docs: readonly SearchEntry[]
  /** Kinds still loading, for `rankSearch`. */
  pending: readonly SearchKind[]
  /** The text of the rules is its own part: without it a rule is still found, by its name. */
  rulesText: { failed: boolean; retry: () => void }
  /** What `answerOf` needs besides the entry. */
  answer: AnswerContext
  /** What `idleSearch` needs, except the searches the shell keeps. */
  idle: Omit<IdleFacts, 'recents'>
  /** Without connection only what was already loaded is searched. */
  offline: boolean
}

export type UseSearchDocs = (options: UseSearchDocsOptions) => SearchDocs
