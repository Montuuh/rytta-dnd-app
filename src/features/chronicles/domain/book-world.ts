import { flatten, type BookDoc, type BookNote } from './book'
import type { Fact, Person } from './chronicle'
import type { Plot, Thread } from './threads'

/** RYT-217: where each note of a chapter shows. A note follows its block's id wherever the block
 * moved; a note whose block was deleted shows beside the block that now stands at its old place
 * (or the last one), marked as orphaned. */
export type PlacedNote = { note: BookNote; orphan: boolean }

export function placeNotes(doc: BookDoc, notes: readonly BookNote[]) {
  const ids = (doc.content ?? []).map((block, i) =>
    'attrs' in block && block.attrs && 'id' in block.attrs && block.attrs.id
      ? block.attrs.id
      : `b${i}`,
  )
  const known = new Set(ids)
  const placed = new Map<string, PlacedNote[]>()
  const add = (key: string, entry: PlacedNote) =>
    placed.set(key, [...(placed.get(key) ?? []), entry])
  for (const note of notes) {
    if (known.has(note.block_id)) add(note.block_id, { note, orphan: false })
    else if (ids.length > 0)
      add(ids[Math.min(Math.max(note.place_index, 0), ids.length - 1)]!, { note, orphan: true })
  }
  return placed
}

/** The id of the top-level block before `blockId`, to anchor an orphaned note above. */
export function blockAbove(doc: BookDoc, blockId: string, placeIndex: number) {
  const ids = (doc.content ?? []).flatMap((block) =>
    'attrs' in block && block.attrs && 'id' in block.attrs && block.attrs.id
      ? [block.attrs.id]
      : [],
  )
  const at = ids.indexOf(blockId)
  const index = at >= 0 ? at - 1 : Math.min(placeIndex, ids.length) - 1
  return index >= 0 ? { id: ids[index]!, index } : ids[0] ? { id: ids[0], index: 0 } : null
}

export type WorldChange =
  | { kind: 'appears'; person: Person }
  | { kind: 'status'; person: Person; fact: Fact }
  | { kind: 'milestone'; person: Person; fact: Fact }
  | { kind: 'thread'; thread: Thread; ended: boolean }
  | { kind: 'plot'; plot: Plot; closed: boolean }

/** What changed in the world at an episode: people who first appear, statuses and milestones from
 * it, threads that start or end there, and plot threads opened or closed there. */
export function worldChanges(
  episode: number | null,
  people: readonly Person[],
  threads: readonly Thread[],
  plots: readonly Plot[],
): WorldChange[] {
  if (episode === null) return []
  const out: WorldChange[] = []
  for (const person of people) {
    if (person.archived) continue
    if (person.first_episode === episode) out.push({ kind: 'appears', person })
    for (const fact of person.facts)
      if (fact.from_episode === episode)
        out.push(
          fact.kind === 'status'
            ? { kind: 'status', person, fact }
            : { kind: 'milestone', person, fact },
        )
  }
  for (const thread of threads) {
    if (thread.from_episode === episode) out.push({ kind: 'thread', thread, ended: false })
    if (thread.until_episode === episode) out.push({ kind: 'thread', thread, ended: true })
  }
  for (const plot of plots) {
    if (plot.from_episode === episode) out.push({ kind: 'plot', plot, closed: false })
    if (plot.closed_episode === episode) out.push({ kind: 'plot', plot, closed: true })
  }
  return out
}

/** The people whose own story changed (round ten, L2 A): first appearance, a status or a
 * milestone. Threads and plot threads do not mark a mention. */
export function changedPeople(changes: readonly WorldChange[]) {
  const ids = new Set<string>()
  for (const change of changes)
    if (change.kind === 'appears' || change.kind === 'status' || change.kind === 'milestone')
      ids.add(change.person.id)
  return ids
}

export type ChangeGroups = {
  /** One entry per person, in the order they first change. */
  people: { person: Person; first: boolean; facts: Fact[] }[]
  started: Thread[]
  ended: Thread[]
  opened: Plot[]
  closed: Plot[]
}

/** The changes of an episode gathered for reading (round ten, L1 A): each person once, and the
 * threads and plot threads in their own groups. */
export function groupChanges(changes: readonly WorldChange[]): ChangeGroups {
  const groups: ChangeGroups = { people: [], started: [], ended: [], opened: [], closed: [] }
  const byPerson = new Map<string, ChangeGroups['people'][number]>()
  for (const change of changes) {
    if (change.kind === 'thread') (change.ended ? groups.ended : groups.started).push(change.thread)
    else if (change.kind === 'plot')
      (change.closed ? groups.closed : groups.opened).push(change.plot)
    else {
      let entry = byPerson.get(change.person.id)
      if (!entry) {
        entry = { person: change.person, first: false, facts: [] }
        byPerson.set(change.person.id, entry)
        groups.people.push(entry)
      }
      if (change.kind === 'appears') entry.first = true
      else entry.facts.push(change.fact)
    }
  }
  return groups
}

/** A short excerpt of a top-level block, to name the controls beside it ("a note beside «…»"). */
export function blockExcerpt(doc: BookDoc, index: number, names: (id: string) => string, max = 40) {
  const block = doc.content?.[index]
  if (!block) return ''
  const text = flatten({ type: 'doc', content: [block] }, names)
    .map((part) => part.text)
    .filter((part) => part !== '✦' && part !== '⁂')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
}
