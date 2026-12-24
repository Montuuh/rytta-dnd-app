import type { DmShows, LiveShow, MyShow, ShowKind, ShowPlayer } from './shows'

/** What a person is called: their character's name, else their username, else `unnamed`. */
export const playerName = (
  { character, name }: Pick<ShowPlayer, 'character' | 'name'>,
  unnamed: string,
) => character?.name ?? name ?? unnamed

/** Of the viewer's line: who shows it and who else has it. */
export type LineKey = 'shows' | 'onlyYou' | 'onlyYouAnd'
export function viewerLine(show: Pick<MyShow, 'by' | 'for_all' | 'others' | 'more'>): {
  key: LineKey | `${LineKey}Dm`
  others: readonly string[]
  /** How many more than those named. */
  more: number
} {
  const alone = show.others.length === 0 && show.more === 0
  const key: LineKey = show.for_all ? 'shows' : alone ? 'onlyYou' : 'onlyYouAnd'
  return {
    key: show.by === null ? `${key}Dm` : key,
    others: show.for_all ? [] : show.others,
    more: show.for_all ? 0 : show.more,
  }
}

/**
 * What the action of "Mostrar a" says and sends. `people` null is everybody, so whoever comes later
 * gets it too; an empty list is nobody chosen, and nothing can be sent.
 */
export function sendWords(
  players: readonly ShowPlayer[],
  chosen: ReadonlySet<string>,
  unnamed: string,
): {
  people: string[] | null
  key: 'sendAll' | 'sendOne' | 'sendOnly' | 'sendSome' | 'show'
  names: string[]
} {
  const here = players.filter(({ absent }) => !absent)
  const picked = here.filter(({ user_id }) => chosen.has(user_id))
  const names = picked.map((player) => playerName(player, unnamed))
  const everybody = picked.length === here.length
  if (here.length === 0) return { people: null, key: 'show', names }
  if (picked.length === 0) return { people: [], key: 'show', names }
  if (everybody) return { people: null, key: here.length === 1 ? 'sendOne' : 'sendAll', names }
  return {
    people: picked.map(({ user_id }) => user_id),
    key: picked.length === 1 ? 'sendOnly' : 'sendSome',
    names,
  }
}

/**
 * The faces after the list is read again. Somebody new comes chosen while nobody had been left out;
 * `before` null is the first reading, with everybody chosen.
 */
export function chosenAfter(
  before: { players: readonly ShowPlayer[]; chosen: ReadonlySet<string> } | null,
  players: readonly ShowPlayer[],
): Set<string> {
  const here = players.filter(({ absent }) => !absent).map(({ user_id }) => user_id)
  if (!before) return new Set(here)
  const present = before.players.filter(({ absent }) => !absent)
  const known = new Set(present.map(({ user_id }) => user_id))
  const allIn = present.every(({ user_id }) => before.chosen.has(user_id))
  return new Set(here.filter((id) => (known.has(id) ? before.chosen.has(id) : allIn)))
}

export type StripPerson = { player: ShowPlayer; open: boolean }
export type StripItem = {
  show: LiveShow
  kind: ShowKind
  /** The DM's name for it, else its title; null says its kind alone. */
  label: string | null
  people: StripPerson[]
  /** Not for all: only these know. */
  some: boolean
  /** For everybody, and there is nobody: it is on the table screen alone. */
  tableOnly: boolean
}
export type StripView =
  { kind: 'none' } | { kind: 'one'; item: StripItem } | { kind: 'several'; items: StripItem[] }

/** On a screen the table may look at: the title the Players read, never the DM's own name for it. */
export const sharedLabel = ({ show: { content } }: StripItem) =>
  ('title' in content && content.title.trim()) || null

/** The DM's strip while something is shown, newest first. */
export function stripView(state: DmShows): StripView {
  const players = new Map(state.players.map((player) => [player.user_id, player]))
  const items = state.live
    .map((show): StripItem => {
      const { content } = show
      const title = 'title' in content ? content.title : ''
      const people = show.people.flatMap(({ user_id, state: opened }) => {
        const player = players.get(user_id)
        return player ? [{ player, open: opened === 'open' }] : []
      })
      return {
        show,
        kind: content.kind,
        label: show.label.trim() || title.trim() || null,
        people,
        some: !show.for_all,
        tableOnly: show.for_all && people.length === 0,
      }
    })
    .sort((a, b) => Date.parse(b.show.shown_at) - Date.parse(a.show.shown_at))
  const [only] = items
  if (!only) return { kind: 'none' }
  return items.length === 1 ? { kind: 'one', item: only } : { kind: 'several', items }
}

/** Who opened something since the last reading, to say it once and together. */
export function newlyOpened(before: DmShows | null, now: DmShows): ShowPlayer[] {
  if (!before) return []
  const openIn = (state: DmShows) =>
    new Set(
      state.live.flatMap(({ id, people }) =>
        people.filter(({ state: at }) => at === 'open').map(({ user_id }) => `${id} ${user_id}`),
      ),
    )
  const known = openIn(before)
  const came = new Set(
    [...openIn(now)].filter((key) => !known.has(key)).map((key) => key.split(' ')[1]),
  )
  return now.players.filter(({ user_id }) => came.has(user_id))
}
