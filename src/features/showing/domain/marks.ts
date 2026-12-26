import type { MyShow } from './shows'

/** What a reader did with something shown, until the database is known to have it. */
export type Marks = Readonly<Record<string, { closed: boolean; at: number }>>

/** Nothing is shown for longer, so no mark is worth keeping. */
const lifeMs = 4 * 60 * 60_000

/** Closing holds the opening: a closed one is never open again. */
export const withMark = (marks: Marks, id: string, closed: boolean, now: number): Marks => ({
  ...marks,
  [id]: { closed: closed || (marks[id]?.closed ?? false), at: now },
})

const without = (marks: Marks, gone: (id: string) => boolean): Marks => {
  const left = Object.entries(marks).filter(([id]) => !gone(id))
  return left.length === Object.keys(marks).length ? marks : Object.fromEntries(left)
}
export const dropMark = (marks: Marks, id: string) => without(marks, (other) => other === id)

/** What is still to be told: those that the last answer brings without their mark. */
export function dueMarks(marks: Marks, shows: readonly MyShow[]) {
  return shows.flatMap(({ id, opened, closed }) => {
    const mark = marks[id]
    return mark && (mark.closed ? !closed : !opened) ? [{ showId: id, closed: mark.closed }] : []
  })
}

/** Without those the answer already has, nor those of something long over. */
export function settleMarks(marks: Marks, shows: readonly MyShow[], now: number): Marks {
  const due = new Set(dueMarks(marks, shows).map(({ showId }) => showId))
  const here = new Set(shows.map(({ id }) => id))
  return without(marks, (id) => (here.has(id) ? !due.has(id) : now - marks[id]!.at > lifeMs))
}

export function readMarks(kept: string | null): Marks {
  try {
    const value: unknown = JSON.parse(kept ?? '')
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).flatMap(([id, mark]) => {
        const { closed, at } = (mark ?? {}) as { closed?: unknown; at?: unknown }
        return typeof closed === 'boolean' && typeof at === 'number' ? [[id, { closed, at }]] : []
      }),
    )
  } catch {
    return {}
  }
}
