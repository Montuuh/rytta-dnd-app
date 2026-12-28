import { fold, type Membership, type Person } from './chronicle'
import { factionsOf, membersAt, type InheritedThread } from './factions'
import { otherEnd, threadMoment, type Plot, type Thread, type ThreadKind } from './threads'

/** A thread as one of its two people sees it: who is at the other end and which way it runs. */
export type Tie = {
  key: string
  thread: Thread
  other: string
  /** The faction it reaches them through; null when it is their own. */
  via: string | null
  /** It runs from the person to the other end. */
  out: boolean
  ended: boolean
}
export type TieGroup = { kind: ThreadKind; ties: Tie[] }

/**
 * RYT-274, H1 A: everyone around a person at an episode, together by the kind of their thread in
 * the order of the map's kinds. Threads that ended go last in their kind.
 */
export function tiesAround(
  personId: string,
  threads: Thread[],
  inherited: InheritedThread[],
  kinds: ThreadKind[],
  people: ReadonlyMap<string, Pick<Person, 'name'>>,
  episode: number,
): TieGroup[] {
  const own: Tie[] = threads
    .filter(
      (thread) =>
        (thread.from_person === personId || thread.to_person === personId) &&
        threadMoment(thread, episode) !== 'later',
    )
    .map((thread) => ({
      key: thread.id,
      thread,
      other: otherEnd(thread, personId),
      via: null,
      out: thread.from_person === personId,
      ended: threadMoment(thread, episode) === 'ended',
    }))
  const received: Tie[] = inherited
    .filter(
      (piece) =>
        piece.person_id === personId &&
        piece.from_episode <= episode &&
        (piece.until_episode === null || episode < piece.until_episode),
    )
    .map((piece) => ({
      key: piece.key,
      thread: piece.thread,
      other: piece.other_id,
      via: piece.faction_id,
      out: piece.thread.from_person === piece.faction_id,
      ended: false,
    }))
  const nameOf = (id: string) => people.get(id)?.name ?? ''
  const ties = [...own, ...received].filter((tie) => people.has(tie.other))
  return kinds
    .map((kind) => ({
      kind,
      ties: ties
        .filter((tie) => tie.thread.kind_id === kind.id)
        .sort(
          (a, b) =>
            Number(a.ended) - Number(b.ended) || nameOf(a.other).localeCompare(nameOf(b.other)),
        ),
    }))
    .filter((group) => group.ties.length > 0)
}

/**
 * The groups in two columns of about the same height, in reading order. A heading counts as a row.
 * A long kind may go on in the second column, never leaving one person alone on either side.
 */
export function splitColumns<T, G extends { ties: T[] }>(groups: G[]): [G[], G[]] {
  const total = groups.reduce((sum, group) => sum + 1 + group.ties.length, 0)
  if (groups.length === 1 && groups[0]!.ties.length < 2) return [groups, []]
  const left: G[] = []
  const right: G[] = []
  let used = 0
  for (const group of groups) {
    const room = total / 2 - used
    const size = 1 + group.ties.length
    if (right.length > 0) right.push(group)
    else if (size <= room + 0.5) {
      left.push(group)
      used += size
    } else {
      const cut = Math.round(room - 1)
      const least = groups.length === 1 ? 1 : 2
      if (cut >= least && group.ties.length - cut >= least) {
        left.push({ ...group, ties: group.ties.slice(0, cut) })
        right.push({ ...group, ties: group.ties.slice(cut) })
      } else if (left.length === 0 || room > size / 2) {
        left.push(group)
        used += size
      } else right.push(group)
    }
  }
  return [left, right]
}

/** What an episode brings to the map (H3 A). Empty at the first one, where everything is new. */
export type News = { threads: Set<string>; people: Set<string>; plots: Set<string> }
export function newsAt(
  episode: number,
  first: number,
  threads: Thread[],
  people: Person[],
  plots: Plot[],
): News {
  const none = episode <= first
  const ids = <T extends { id: string }>(list: T[], isNew: (item: T) => boolean) =>
    new Set(none ? [] : list.filter(isNew).map((item) => item.id))
  return {
    threads: ids(threads, (thread) => thread.from_episode === episode),
    people: ids(people, (person) => person.kind !== 'faction' && person.first_episode === episode),
    plots: ids(plots, (plot) => plot.from_episode === episode),
  }
}

/** The faction most of the table's characters are in at an episode; null without one. */
export function partyFaction(people: Person[], memberships: Membership[], episode: number) {
  const played = new Set(people.filter((p) => p.played_by.trim()).map((p) => p.id))
  let best: { faction: Person; count: number } | null = null
  for (const faction of people) {
    if (faction.kind !== 'faction' || faction.archived) continue
    const count = membersAt(memberships, faction.id, episode).filter((m) =>
      played.has(m.person_id),
    ).length
    if (count > (best?.count ?? 0)) best = { faction, count }
  }
  return best?.faction ?? null
}

/** The table's own people: those somebody plays, and whoever travels in their faction. */
export function partyPeople(people: Person[], memberships: Membership[], episode: number) {
  const ids = new Set(people.filter((p) => p.played_by.trim()).map((p) => p.id))
  const faction = partyFaction(people, memberships, episode)
  if (faction) {
    ids.add(faction.id)
    for (const m of membersAt(memberships, faction.id, episode)) ids.add(m.person_id)
  }
  return ids
}

/** H2 A: the loose ends by whom they touch: the party, the rest of the world, nobody yet. */
export function plotsByReach(plots: Plot[], party: ReadonlySet<string>) {
  const ours = plots.filter((plot) => plot.people.some((id) => party.has(id)))
  const nobody = plots.filter((plot) => plot.people.length === 0)
  const world = plots.filter((plot) => plot.people.length > 0 && !ours.includes(plot))
  return { party: ours, world, nobody }
}

/** H7 A: the cast entry of a Player's character, by its name or one of its aliases. */
export function castOfCharacter(people: Person[], character: string | null | undefined) {
  const wanted = fold((character ?? '').trim())
  if (!wanted) return null
  const named = (person: Person) =>
    [person.name, ...person.aliases].some((name) => fold(name.trim()) === wanted)
  const own = people.filter((p) => p.kind !== 'faction' && !p.archived)
  return own.find((p) => named(p) && p.played_by.trim()) ?? own.find(named) ?? null
}

export type FactionGroup = { faction: Person | null; people: Person[] }

/**
 * H6 A: people under the faction they mainly belong to at the episode, so each stands once; the
 * party's faction first, then the larger ones; whoever is in none goes last.
 */
export function byMainFaction(
  people: Person[],
  factions: ReadonlyMap<string, Person>,
  memberships: Membership[],
  episode: number,
  party: string | null,
): FactionGroup[] {
  const groups = new Map<string, Person[]>()
  const none: Person[] = []
  for (const person of people) {
    if (person.kind === 'faction') continue
    const main = factionsOf(memberships, person.id).find(
      (m) =>
        m.from_episode <= episode &&
        (m.until_episode === null || episode < m.until_episode) &&
        factions.has(m.faction_id),
    )
    if (main) groups.set(main.faction_id, [...(groups.get(main.faction_id) ?? []), person])
    else none.push(person)
  }
  const sorted = [...groups]
    .map(([id, list]) => ({ faction: factions.get(id)!, people: list }))
    .sort(
      (a, b) =>
        Number(b.faction.id === party) - Number(a.faction.id === party) ||
        b.people.length - a.people.length ||
        a.faction.name.localeCompare(b.faction.name),
    )
  return none.length > 0 ? [...sorted, { faction: null, people: none }] : sorted
}
