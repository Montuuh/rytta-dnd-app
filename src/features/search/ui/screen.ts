import type { IdleCondition, IdleSection } from '../domain/idle'
import { kindLabel, line, type SearchText } from '../domain/text'
import type { SearchEntry, SearchEntryOf, SearchKind } from '../domain/types'
import type { Results } from './results'
import type { ShellState } from './shell'

/** One row the arrows reach and Enter or a touch chooses. */
export type SearchOption =
  | { id: string; type: 'entry'; entry: SearchEntry }
  | { id: string; type: 'condition'; condition: IdleCondition }
  | { id: string; type: 'action'; ruleId: string }
  | { id: string; type: 'recent'; query: string }
  | { id: string; type: 'more'; kind: SearchKind; total: number; next: string | null }
  | { id: string; type: 'all-actions'; total: number; next: string | null }
export type SearchBlock = {
  id: string
  /** Null for the best match: its own kind is the label. */
  label: SearchText | null
  /** `places` and `actions` are short names, two by two. */
  part: 'best' | 'conditions' | 'actions' | 'places' | 'recent' | 'rows'
  options: SearchOption[]
}
/** `settling`: what fits the moment is about to arrive, so nothing is drawn that it would move. */
export type SearchScreen = {
  state: 'settling' | 'idle' | 'found' | 'waiting' | 'none'
  blocks: SearchBlock[]
}

const rowId = (entry: SearchEntry) => `${entry.kind}:${entry.id}`
const rows = (entries: readonly SearchEntry[]): SearchOption[] =>
  entries.map((entry) => ({ id: rowId(entry), type: 'entry', entry }))

export function resultsScreen({ state, best, groups }: Results): SearchScreen {
  const blocks: SearchBlock[] = groups.map(({ id, kind, rows: entries, folded, next }) => ({
    id,
    label: kindLabel(kind),
    part: 'rows',
    options: [
      ...rows(entries),
      ...(folded === null
        ? []
        : [
            {
              id: `more:${id}`,
              type: 'more' as const,
              kind,
              total: folded,
              next: next && rowId(next),
            },
          ]),
    ],
  }))
  if (best) blocks.unshift({ id: 'best', label: null, part: 'best', options: rows([best]) })
  return { state: state === 'idle' ? 'waiting' : state, blocks }
}

const conditions = (list: readonly IdleCondition[]): SearchOption[] =>
  list.map((condition) => ({ id: `condition:${condition.id}`, type: 'condition', condition }))

function goBlocks(entries: readonly SearchEntryOf<'go'>[]): SearchBlock[] {
  const of = (place: string) => entries.filter(({ source }) => source.place === place)
  const block = (id: string, label: SearchText, list: SearchEntryOf<'go'>[]): SearchBlock[] =>
    list.length > 0 ? [{ id, label, part: 'places', options: rows(list) }] : []
  return [
    ...block('panels', line('search.idle.panels'), of('panel')),
    ...block('go-actions', line('search.idle.actions'), of('action')),
  ]
}

function idleBlocks(section: IdleSection, allActions: boolean): SearchBlock[] {
  switch (section.kind) {
    case 'affects':
      return [
        {
          id: 'conditions',
          label: line('search.idle.affects'),
          part: 'conditions',
          options: conditions(section.conditions),
        },
      ]
    case 'acting':
      return [
        {
          id: 'conditions',
          label: line('search.idle.acting', { name: section.name }),
          part: 'conditions',
          options: conditions(section.conditions),
        },
      ]
    case 'turn': {
      const rest = section.all.filter((id) => !section.shown.includes(id))
      const ids = allActions ? [...section.shown, ...rest] : section.shown
      const options: SearchOption[] = ids.map((ruleId) => ({
        id: `turn:${ruleId}`,
        type: 'action',
        ruleId,
      }))
      if (!allActions && rest.length > 0)
        options.push({
          id: 'all-actions',
          type: 'all-actions',
          total: section.all.length,
          next: `turn:${rest[0]}`,
        })
      return [{ id: 'turn', label: line('search.idle.turn'), part: 'actions', options }]
    }
    case 'recent':
      return [
        {
          id: 'recent',
          label: line('search.idle.recent'),
          part: 'recent',
          options: section.queries.map((query) => ({
            id: `recent:${query}`,
            type: 'recent',
            query,
          })),
        },
      ]
    case 'go':
      return goBlocks(section.entries)
  }
}

/** The order the sections were first drawn in; null until they are. */
export type IdleOrder = readonly IdleSection['kind'][]

/**
 * What shows before typing. `ready` says the reader's moment (conditions, turn) is known or was
 * waited for long enough; from then on a section that arrives goes below the ones on screen.
 */
export function idleOrder(
  shown: IdleOrder | null,
  sections: readonly IdleSection[],
  ready: boolean,
): IdleOrder | null {
  if (shown === null && !ready) return null
  const added = sections.map(({ kind }) => kind).filter((kind) => !shown?.includes(kind))
  return shown && added.length === 0 ? shown : [...(shown ?? []), ...added]
}

export function idleScreen(
  order: IdleOrder | null,
  sections: readonly IdleSection[],
  allActions: boolean,
): SearchScreen {
  if (order === null) return { state: 'settling', blocks: [] }
  const placed = [...sections].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  return { state: 'idle', blocks: placed.flatMap((section) => idleBlocks(section, allActions)) }
}

export const optionsOf = (screen: SearchScreen) => screen.blocks.flatMap(({ options }) => options)

/**
 * What Enter chooses. For typed words, the picked option, or the first when nothing is picked or
 * what was picked has left. Before typing nobody has asked for anything: only what the arrows
 * reached.
 */
export function activeOption(
  options: readonly SearchOption[],
  { query, active, keys }: Pick<ShellState, 'query' | 'active' | 'keys'>,
): SearchOption | null {
  const picked = options.find(({ id }) => id === active) ?? null
  return query.trim() ? (picked ?? options[0] ?? null) : keys ? picked : null
}

/** What choosing an option does. */
export type Choice =
  | { do: 'read'; ruleId: string }
  | { do: 'visit'; entry: SearchEntry }
  | { do: 'run'; query: string }
  | { do: 'expand'; kind: SearchKind; next: string | null }
  | { do: 'all-actions'; next: string | null }

export function choiceOf(option: SearchOption): Choice {
  switch (option.type) {
    case 'entry': {
      const { source } = option.entry
      return source.kind === 'rule' || source.kind === 'house'
        ? { do: 'read', ruleId: source.entry.id }
        : { do: 'visit', entry: option.entry }
    }
    case 'condition':
      return { do: 'read', ruleId: option.condition.id }
    case 'action':
      return { do: 'read', ruleId: option.ruleId }
    case 'recent':
      return { do: 'run', query: option.query }
    case 'more':
      return { do: 'expand', kind: option.kind, next: option.next }
    case 'all-actions':
      return { do: 'all-actions', next: option.next }
  }
}
