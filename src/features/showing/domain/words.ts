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
 * Whom the DM is about to show it to. What is kept is who is out, not who is in: absent people have no
 * tick to look at, and one who was taken out has to stay out when they come back.
 */
export type Faces = {
  players: readonly ShowPlayer[]
  /** Taken out by the DM, or come after somebody had been. Only the DM's own touch takes one from here,
   * wherever they are meanwhile. */
  out: ReadonlySet<string>
  /** Those the DM has had in front as present. */
  met: ReadonlySet<string>
}

/** The faces, as the list is first read and each time it is read again. */
export function facesAfter(before: Faces | null, players: readonly ShowPlayer[]): Faces {
  const here = players.filter(({ absent }) => !absent).map(({ user_id }) => user_id)
  const { out, met } = before ?? { out: new Set<string>(), met: new Set<string>() }
  const fresh = here.filter((id) => !met.has(id))
  return {
    players,
    out: out.size === 0 ? out : new Set([...out, ...fresh]),
    met: new Set([...met, ...here]),
  }
}

/** The DM touches a face: out, or in again. */
export function touchFace(faces: Faces, id: string): Faces {
  const out = new Set(faces.out)
  if (!out.delete(id)) out.add(id)
  return { ...faces, out }
}

/** "Todos": those in front. One taken out who is not here is not among them, and stays out. */
export function takeAll(faces: Faces): Faces {
  const here = new Set(faces.players.filter(({ absent }) => !absent).map(({ user_id }) => user_id))
  return { ...faces, out: new Set([...faces.out].filter((id) => !here.has(id))) }
}
/** "Ninguno", to choose from there. */
export const takeNone = (faces: Faces): Faces => ({
  ...faces,
  out: new Set([
    ...faces.out,
    ...faces.players.filter(({ absent }) => !absent).map(({ user_id }) => user_id),
  ]),
})

export const willSee = ({ out }: Faces, { user_id, absent }: ShowPlayer) =>
  !absent && !out.has(user_id)

/**
 * What the action of "Mostrar a" says and sends. `people` null is everybody: whoever comes later gets it
 * too, and the table screen shows it. So it is only for when nobody is out, present or not. An empty
 * list is nobody chosen, and nothing can be sent.
 */
export function sendWords(
  faces: Faces,
  unnamed: string,
): {
  people: string[] | null
  key: 'sendAll' | 'sendOne' | 'sendOnly' | 'sendSome' | 'show'
  names: string[]
} {
  const picked = faces.players.filter((player) => willSee(faces, player))
  const names = picked.map((player) => playerName(player, unnamed))
  const people = faces.out.size === 0 ? null : picked.map(({ user_id }) => user_id)
  if (picked.length === 0) return { people, key: 'show', names }
  const one = picked.length === 1
  return people === null
    ? { people, key: one ? 'sendOne' : 'sendAll', names }
    : { people, key: one ? 'sendOnly' : 'sendSome', names }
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

/**
 * Whether taking the former away loses nothing now that it is shown again: whoever still has it in what
 * they keep was given the new one too. One who had gone on to something else was not.
 */
export const takesItsPlace = (
  former: { keep: boolean; people: readonly { user_id: string }[] },
  again: { keep: boolean; people: readonly { user_id: string }[] },
) =>
  !former.keep ||
  (again.keep &&
    former.people.every(({ user_id }) => again.people.some((one) => one.user_id === user_id)))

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
