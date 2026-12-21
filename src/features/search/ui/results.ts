import { expandedRows, groupRows, rankSearch, type SearchHeld } from '../domain/rank'
import { searchKinds, type SearchEntry, type SearchKind, type SearchRole } from '../domain/types'

export type ResultsInput = {
  docs: readonly SearchEntry[]
  query: string
  role: SearchRole
  expanded: readonly SearchKind[]
  pending: readonly SearchKind[]
}
export type ResultGroup = {
  /** The kind, or `kind+` for what arrived once the group was already on screen. */
  id: string
  kind: SearchKind
  rows: readonly SearchEntry[]
  /** How many there are in all when "Ver los N" unfolds them, else null. */
  folded: number | null
  /** The first row "Ver los N" would bring. */
  next: SearchEntry | null
}
export type Results = {
  input: ResultsInput | null
  state: 'idle' | 'found' | 'waiting' | 'none'
  best: SearchEntry | null
  groups: readonly ResultGroup[]
  found: number
  held: SearchHeld | null
}
export const noResults: Results = {
  input: null,
  state: 'idle',
  best: null,
  groups: [],
  found: 0,
  held: null,
}

const whole: ReadonlySet<SearchKind> = new Set(searchKinds)
const alike = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((one, at) => one === b[at])
const sameInput = (a: ResultsInput | null, b: ResultsInput) =>
  a !== null &&
  a.docs === b.docs &&
  a.query === b.query &&
  a.role === b.role &&
  alike(a.expanded, b.expanded) &&
  alike(a.pending, b.pending)

function group(
  id: string,
  kind: SearchKind,
  rows: readonly SearchEntry[],
  all: readonly SearchEntry[],
  total: number,
  folds: boolean,
): ResultGroup {
  const folded = folds && total > rows.length
  return {
    id,
    kind,
    rows,
    folded: folded ? total : null,
    next: folded ? (all.find((row) => !rows.some((one) => one.id === row.id)) ?? null) : null,
  }
}

/**
 * The results on screen after `input`. For a new query, the ranking as it comes. For the same one,
 * something arrived or left while the reader looks (a slow kind, the text of the rules): what is on
 * screen keeps its place and what is new goes below everything, so no row moves under the finger.
 * The same input gives back the same object.
 */
export function nextResults(prev: Results, input: ResultsInput): Results {
  if (sameInput(prev.input, input)) return prev
  const ranked = rankSearch(input.docs, input.query, {
    role: input.role,
    expanded: whole,
    pending: input.pending,
    held: prev.held,
  })
  const again = prev.held !== null && prev.held.query === ranked.held?.query
  const byKind = new Map(ranked.groups.map((one) => [one.kind, one]))
  const groups: ResultGroup[] = []
  const late: ResultGroup[] = []

  for (const kind of ranked.groups.map((one) => one.kind)) {
    const { rows: all, total } = byKind.get(kind)!
    const unfolded = input.expanded.includes(kind)
    const shown = again ? prev.groups.find((one) => one.id === kind) : undefined
    if (!shown) {
      const rows = all.slice(0, unfolded ? expandedRows : groupRows)
      groups.push(group(kind, kind, rows, all, total, !unfolded))
      continue
    }
    const now = new Map(all.map((row) => [row.id, row]))
    const still = (rows: readonly SearchEntry[]) =>
      rows.flatMap((row) => {
        const found = now.get(row.id)
        return found ? [found] : []
      })
    const kept = still(shown.rows)
    const rest = all.filter((row) => !kept.includes(row))
    if (unfolded && !prev.input?.expanded.includes(kind)) {
      groups.push(group(kind, kind, [...kept, ...rest], all, total, false))
      continue
    }
    if (shown.folded !== null) {
      const rows = [...kept, ...rest].slice(0, groupRows)
      groups.push(group(kind, kind, rows, all, total, true))
      continue
    }
    if (kept.length > 0) groups.push(group(kind, kind, kept, all, total, false))
    const before = still(prev.groups.find((one) => one.id === `${kind}+`)?.rows ?? [])
    const added = [...before, ...rest.filter((row) => !before.includes(row))]
    if (added.length === 0) continue
    const extra = group(`${kind}+`, kind, added.slice(0, groupRows), added, added.length, true)
    late.push(extra.folded === null ? extra : { ...extra, folded: total })
  }

  // Late rows of a group stay where they first appeared, also when another kind lands after them.
  const drawn = again ? prev.groups.map((one) => one.id) : []
  const place = (one: ResultGroup) => {
    const at = drawn.indexOf(one.id)
    return at === -1 ? drawn.length : at
  }
  const ordered = [...groups, ...late].sort((a, b) => place(a) - place(b))
  return {
    input,
    state: ranked.state,
    best: ranked.best,
    groups: ordered,
    found: ranked.found,
    held: ranked.held,
  }
}
