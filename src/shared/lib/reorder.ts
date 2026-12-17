/**
 * Moves `id` so it sits before the item now at `before` (an index into `ids` before the move;
 * `ids.length` puts it last). Unknown ids leave the list as it is.
 */
export function moveBefore<T>(ids: readonly T[], id: T, before: number): T[] {
  const next = [...ids]
  const from = next.indexOf(id)
  if (from < 0) return next
  next.splice(from, 1)
  next.splice(Math.max(0, Math.min(before > from ? before - 1 : before, next.length)), 0, id)
  return next
}

/** Puts `group` in the places its members already hold inside `all`; other items stay put. */
export function reorderWithin<T>(all: readonly T[], group: readonly T[]): T[] {
  const members = new Set(group)
  let at = 0
  return all.map((item) => (members.has(item) ? group[at++]! : item))
}
