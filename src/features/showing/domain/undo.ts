import type { LiveShow } from './shows'

/** Something that has just been stopped, which can be shown again as it was. */
export type Stopped = {
  showId: string
  /** The same people; null when it was for everybody. */
  people: string[] | null
  keep: boolean
}

/**
 * What undoing a stop would send, with everything that was on screen then; null when there is no way
 * back. Whoever had it may all have gone on to something else, and what was for everybody would
 * come back over the note that somebody is being shown apart, and end it.
 */
export function undoOf(
  { id, for_all, people, keep }: Pick<LiveShow, 'id' | 'for_all' | 'people' | 'keep'>,
  live: readonly Pick<LiveShow, 'id' | 'people'>[],
): Stopped | null {
  if (for_all)
    return live.some((other) => other.id !== id && other.people.length > 0)
      ? null
      : { showId: id, people: null, keep }
  return people.length === 0
    ? null
    : { showId: id, people: people.map(({ user_id }) => user_id), keep }
}
