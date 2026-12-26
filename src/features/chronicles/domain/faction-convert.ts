import {
  personDraft,
  type Membership,
  type MembershipDraft,
  type Person,
  type PersonDraft,
} from './chronicle'
import { inheritedThreads, isFaction } from './factions'
import { threadDraft, type Sticky, type Thread, type ThreadDraft } from './threads'

/**
 * RYT-240, ADR 068 decision 7: threads repeated to every member of a faction, which one faction
 * thread can stand for. Only proposed when the story reads the same after the change, for every
 * member in every episode.
 */
export type Bundle = {
  key: string
  faction_id: string
  other_id: string
  /** Whether the thread goes from the other end to the faction (Evran → El grupo). */
  toFaction: boolean
  kind_id: string
  motive: string
  certainty: Thread['certainty']
  dm_only: boolean
  from_episode: number
  until_episode: number | null
  /** The member threads one faction thread replaces. */
  removed: Thread[]
  /** Member threads with the same other end and kind that stay as they are. */
  kept: Thread[]
}

/** A membership the conversion sets: the one it changes, or null for a new one. */
export type MembershipPlan = {
  membership: Membership | null
  person_id: string
  faction_id: string
  from_episode: number
  until_episode: number | null
  main: boolean
}

export type Conversion = {
  bundles: Bundle[]
  memberships: MembershipPlan[]
  before: number
  after: number
}

const open = Number.POSITIVE_INFINITY
const end = (until: number | null) => until ?? open
const back = (until: number) => (until === open ? null : until)
const holds = (span: { from_episode: number; until_episode: number | null }, episode: number) =>
  span.from_episode <= episode && episode < end(span.until_episode)

type Candidate = Omit<Bundle, 'kept'> & { members: Map<string, Thread> }

/** Every member thread grouped by faction, other end, direction, kind, motive, certainty and flag. */
function candidates(
  threads: Thread[],
  memberships: Membership[],
  people: Pick<Person, 'id' | 'kind'>[],
  noted: Set<string>,
): Candidate[] {
  const factions = people.filter(isFaction).map((p) => p.id)
  const out: Candidate[] = []
  for (const faction of factions) {
    const members = new Set(
      memberships.filter((m) => m.faction_id === faction).map((m) => m.person_id),
    )
    const groups = new Map<string, Candidate>()
    for (const thread of threads) {
      if (thread.picture || noted.has(thread.id)) continue
      const ends: [string, string, boolean][] = [
        [thread.to_person, thread.from_person, true],
        [thread.from_person, thread.to_person, false],
      ]
      for (const [member, other, toFaction] of ends) {
        if (!members.has(member) || members.has(other) || other === faction) continue
        const key = [
          faction,
          other,
          toFaction,
          thread.kind_id,
          thread.motive,
          thread.certainty,
          thread.dm_only,
        ].join('|')
        const group = groups.get(key) ?? {
          key,
          faction_id: faction,
          other_id: other,
          toFaction,
          kind_id: thread.kind_id,
          motive: thread.motive,
          certainty: thread.certainty,
          dm_only: thread.dm_only,
          from_episode: open,
          until_episode: null,
          removed: [],
          members: new Map<string, Thread>(),
        }
        groups.set(key, group)
        // A member with two such threads keeps the later one as it is.
        const had = group.members.get(member)
        if (had && had.from_episode <= thread.from_episode) continue
        group.members.set(member, thread)
      }
    }
    for (const group of groups.values()) {
      if (group.members.size < 2) continue
      const removed = [...group.members.values()]
      const until = Math.max(...removed.map((t) => end(t.until_episode)))
      out.push({
        ...group,
        removed,
        from_episode: Math.min(...removed.map((t) => t.from_episode)),
        until_episode: back(until),
      })
    }
  }
  return out.sort((a, b) => b.removed.length - a.removed.length || a.key.localeCompare(b.key))
}

const mostCommon = (values: number[]) => {
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]
}

/**
 * The memberships the bundles need: a member whose thread starts after the faction thread joined
 * then, one whose thread ends before it left then. Others keep their membership.
 */
function deduce(bundles: Candidate[], memberships: Membership[]): MembershipPlan[] {
  const plans: MembershipPlan[] = []
  const byMember = new Map<
    string,
    { faction: string; person: string; pieces: [Candidate, Thread][] }
  >()
  for (const bundle of bundles)
    for (const [person, thread] of bundle.members) {
      const key = `${bundle.faction_id}|${person}`
      const entry = byMember.get(key) ?? { faction: bundle.faction_id, person, pieces: [] }
      entry.pieces.push([bundle, thread])
      byMember.set(key, entry)
    }
  for (const { faction, person, pieces } of byMember.values()) {
    const own = memberships.filter((m) => m.person_id === person && m.faction_id === faction)
    if (own.length > 1) continue
    const current = own[0] ?? null
    const exactFrom = pieces
      .filter(([b, t]) => t.from_episode > b.from_episode)
      .map(([, t]) => t.from_episode)
    const exactUntil = pieces
      .filter(([b, t]) => end(t.until_episode) < end(b.until_episode))
      .map(([, t]) => end(t.until_episode))
    const from = exactFrom.length
      ? mostCommon(exactFrom)
      : Math.min(current?.from_episode ?? open, ...pieces.map(([b]) => b.from_episode))
    const until = exactUntil.length
      ? mostCommon(exactUntil)
      : current
        ? Math.max(end(current.until_episode), ...pieces.map(([b]) => end(b.until_episode)))
        : Math.max(...pieces.map(([b]) => end(b.until_episode)))
    if (current && current.from_episode === from && end(current.until_episode) === until) continue
    plans.push({
      membership: current,
      person_id: person,
      faction_id: faction,
      from_episode: from,
      until_episode: back(until),
      main: current ? current.main : !memberships.some((m) => m.person_id === person && m.main),
    })
  }
  return plans
}

/** What each person holds in each episode: their own threads and the ones their factions give. */
function readings(
  threads: Thread[],
  memberships: Membership[],
  people: Pick<Person, 'id' | 'kind'>[],
  who: Set<string>,
  last: number,
) {
  const inherited = inheritedThreads(threads, memberships, people)
  const out = new Map<string, string>()
  for (const person of who)
    for (let episode = 1; episode <= last; episode++) {
      const lines: string[] = []
      for (const t of threads) {
        if ((t.from_person !== person && t.to_person !== person) || !holds(t, episode)) continue
        const out = t.from_person === person
        lines.push(
          [
            out ? t.to_person : t.from_person,
            out,
            t.kind_id,
            t.motive,
            t.certainty,
            t.dm_only,
          ].join('|'),
        )
      }
      for (const piece of inherited) {
        if (piece.person_id !== person || !holds(piece, episode)) continue
        const t = piece.thread
        const out = t.from_person === piece.faction_id
        lines.push([piece.other_id, out, t.kind_id, t.motive, t.certainty, t.dm_only].join('|'))
      }
      out.set(`${person}|${episode}`, lines.sort().join('\n'))
    }
  return out
}

const factionThread = (bundle: Candidate, id: string): Thread => ({
  ...bundle.removed[0]!,
  id,
  from_person: bundle.toFaction ? bundle.other_id : bundle.faction_id,
  to_person: bundle.toFaction ? bundle.faction_id : bundle.other_id,
  from_episode: bundle.from_episode,
  until_episode: bundle.until_episode,
  revision: 0,
})

function apply(threads: Thread[], memberships: Membership[], bundles: Candidate[]) {
  const gone = new Set(bundles.flatMap((b) => b.removed.map((t) => t.id)))
  const plans = deduce(bundles, memberships)
  const changed = new Map(plans.filter((p) => p.membership).map((p) => [p.membership!.id, p]))
  return {
    plans,
    threads: [
      ...threads.filter((t) => !gone.has(t.id)),
      ...bundles.map((b) => factionThread(b, `bundle:${b.key}`)),
    ],
    memberships: [
      ...memberships.map((m) => {
        const plan = changed.get(m.id)
        return plan
          ? { ...m, from_episode: plan.from_episode, until_episode: plan.until_episode }
          : m
      }),
      ...plans
        .filter((p) => !p.membership)
        .map((p, i) => ({
          ...memberships[0]!,
          id: `new:${i}`,
          person_id: p.person_id,
          faction_id: p.faction_id,
          from_episode: p.from_episode,
          until_episode: p.until_episode,
          main: p.main,
          dm_only: false,
        })),
    ],
  }
}

export type Secret = { people: Set<string>; kinds: Set<string> }

/** The threads and memberships a Player receives. */
const seen = (secret: Secret, threads: Thread[], memberships: Membership[]) =>
  [
    threads.filter(
      (t) =>
        !t.dm_only &&
        !secret.kinds.has(t.kind_id) &&
        !secret.people.has(t.from_person) &&
        !secret.people.has(t.to_person),
    ),
    memberships.filter(
      (m) => !m.dm_only && !secret.people.has(m.person_id) && !secret.people.has(m.faction_id),
    ),
  ] as [Thread[], Membership[]]

/**
 * The bundles the reader can convert, with the memberships they need. A bundle is kept only when
 * every member of its faction reads the same threads in every episode before and after.
 */
export function findConversion(
  threads: Thread[],
  memberships: Membership[],
  people: Pick<Person, 'id' | 'kind'>[],
  options: {
    stickies?: Pick<Sticky, 'thread_id'>[]
    /** For the DM: what Players do not see, so that their reading must not change either. */
    secret?: Secret | null
    /** Only these bundles (their keys), when the reader leaves some out. */
    only?: Set<string> | null
  } = {},
): Conversion {
  const { stickies = [], secret = null, only = null } = options
  const noted = new Set(stickies.map((s) => s.thread_id).filter((id): id is string => id !== null))
  const last =
    Math.max(
      1,
      ...threads.flatMap((t) => [t.from_episode, t.until_episode ?? 0]),
      ...memberships.flatMap((m) => [m.from_episode, m.until_episode ?? 0]),
    ) + 1
  const accepted: Candidate[] = []
  const used = new Set<string>()
  for (const candidate of candidates(threads, memberships, people, noted)) {
    if (only && !only.has(candidate.key)) continue
    if (candidate.removed.some((t) => used.has(t.id))) continue
    const trial = [...accepted, candidate]
    const after = apply(threads, memberships, trial)
    const who = new Set(
      [...memberships, ...after.memberships]
        .filter((m) => trial.some((b) => b.faction_id === m.faction_id))
        .map((m) => m.person_id),
    )
    const same = (before: [Thread[], Membership[]], next: [Thread[], Membership[]]) => {
      const was = readings(before[0], before[1], people, who, last)
      const now = readings(next[0], next[1], people, who, last)
      return [...was].every(([key, lines]) => now.get(key) === lines)
    }
    if (!same([threads, memberships], [after.threads, after.memberships])) continue
    if (
      secret &&
      !same(seen(secret, threads, memberships), seen(secret, after.threads, after.memberships))
    )
      continue
    accepted.push(candidate)
    for (const t of candidate.removed) used.add(t.id)
  }
  const plans = deduce(accepted, memberships)
  const bundles = accepted.map(({ members, ...bundle }): Bundle => {
    const removed = new Set(bundle.removed.map((t) => t.id))
    const inside = new Set([
      ...members.keys(),
      ...memberships.filter((m) => m.faction_id === bundle.faction_id).map((m) => m.person_id),
    ])
    const kept = threads.filter(
      (t) =>
        !removed.has(t.id) &&
        t.kind_id === bundle.kind_id &&
        ((inside.has(t.from_person) && t.to_person === bundle.other_id) ||
          (inside.has(t.to_person) && t.from_person === bundle.other_id)),
    )
    return { ...bundle, kept }
  })
  const removed = bundles.reduce((sum, b) => sum + b.removed.length, 0)
  return {
    bundles,
    memberships: plans,
    before: threads.length,
    after: threads.length - removed + bundles.length,
  }
}

/** Collective words that mark a cast entry as a group (ES and EN). */
const collective =
  /^(los|las|the)\s|\b(consejo|clan|corte|gremio|orden|banda|compañía|hermandad|tripulación|mercenarios|piratas|council|guild|order|crew|band|court|company|brotherhood|mercenaries|pirates)\b|\s(y|and|&)\s/i

/** RYT-240, P11 A: people entries that read as groups, offered one by one as factions. */
export function groupEntries(people: Person[]) {
  return people.filter((p) => !isFaction(p) && !p.archived && collective.test(p.name.trim()))
}

/** One write of a batch (20270210120000_chronicle_batch), handed to the RPC that does it. */
export type BatchOp =
  | { element: 'thread'; action: 'save'; id: string; revision: number | null; payload: ThreadDraft }
  | { element: 'thread' | 'membership'; action: 'delete'; id: string; revision: number }
  | {
      element: 'membership'
      action: 'save'
      id: string
      revision: number | null
      payload: MembershipDraft
    }
  | { element: 'person'; action: 'save'; id: string; revision: number | null; payload: PersonDraft }

/** What an RPC of the batch answered: the element with its new revision, or `deleted`. */
export type BatchAnswer = { id: string; revision?: number; deleted?: boolean }

const membershipDraft = (m: Membership): MembershipDraft => ({
  person_id: m.person_id,
  faction_id: m.faction_id,
  from_episode: m.from_episode,
  until_episode: m.until_episode,
  main: m.main,
  dm_only: m.dm_only,
})

/** The writes of a conversion: each faction thread, the copies it replaces, then the memberships. */
export function conversionOps(conversion: Conversion, newId: () => string): BatchOp[] {
  return [
    ...conversion.memberships.map((plan): BatchOp => ({
      element: 'membership',
      action: 'save',
      id: plan.membership?.id ?? newId(),
      revision: plan.membership?.revision ?? null,
      payload: {
        person_id: plan.person_id,
        faction_id: plan.faction_id,
        from_episode: plan.from_episode,
        until_episode: plan.until_episode,
        main: plan.main,
        dm_only: plan.membership?.dm_only ?? false,
      },
    })),
    ...conversion.bundles.flatMap((bundle): BatchOp[] => [
      {
        element: 'thread',
        action: 'save',
        id: newId(),
        revision: null,
        payload: {
          from_person: bundle.toFaction ? bundle.other_id : bundle.faction_id,
          to_person: bundle.toFaction ? bundle.faction_id : bundle.other_id,
          kind_id: bundle.kind_id,
          motive: bundle.motive,
          certainty: bundle.certainty,
          from_episode: bundle.from_episode,
          until_episode: bundle.until_episode,
          picture_id: null,
          dm_only: bundle.dm_only,
        },
      },
      ...bundle.removed.map((t): BatchOp => ({
        element: 'thread',
        action: 'delete',
        id: t.id,
        revision: t.revision,
      })),
    ]),
  ]
}

/** A group entry becomes a faction (P11 A): it leaves the factions it was in, then changes kind. */
export function groupOps(entry: Person, memberships: Membership[]): BatchOp[] {
  return [
    ...memberships
      .filter((m) => m.person_id === entry.id)
      .map((m): BatchOp => ({
        element: 'membership',
        action: 'delete',
        id: m.id,
        revision: m.revision,
      })),
    {
      element: 'person',
      action: 'save',
      id: entry.id,
      revision: entry.revision,
      payload: { ...personDraft(entry), kind: 'faction' },
    },
  ]
}

export type Draft = ThreadDraft | MembershipDraft | PersonDraft

/** What each element of the reader's data holds now, to write it back. */
export function draftsOf(before: {
  threads: Thread[]
  memberships: Membership[]
  people: Person[]
}): Map<string, Draft> {
  return new Map<string, Draft>([
    ...before.threads.map((t): [string, Draft] => [t.id, threadDraft(t)]),
    ...before.memberships.map((m): [string, Draft] => [m.id, membershipDraft(m)]),
    ...before.people.map((p): [string, Draft] => [p.id, personDraft(p)]),
  ])
}

/** What a batch writes into each element it saves: what undoing its undo writes back. */
export const draftsOfOps = (ops: BatchOp[]) =>
  new Map<string, Draft>(
    ops.flatMap((op): [string, Draft][] => (op.action === 'save' ? [[op.id, op.payload]] : [])),
  )

/**
 * The batch that undoes another, from what it wrote, what each RPC answered and what the elements
 * held before: in reverse order, a created element deleted, a deleted one saved again with its id,
 * an edited one saved back.
 */
export function invertOps(ops: BatchOp[], answers: BatchAnswer[], prior: Map<string, Draft>) {
  return ops
    .map((op, i): BatchOp => {
      const revision = answers[i]?.revision ?? 0
      const draft = prior.get(op.id)
      if (op.action === 'delete') {
        if (!draft) throw new Error('unavailable')
        return op.element === 'thread'
          ? {
              element: 'thread',
              action: 'save',
              id: op.id,
              revision: null,
              payload: draft as ThreadDraft,
            }
          : {
              element: 'membership',
              action: 'save',
              id: op.id,
              revision: null,
              payload: draft as MembershipDraft,
            }
      }
      if (op.revision === null && op.element !== 'person')
        return { element: op.element, action: 'delete', id: op.id, revision }
      if (!draft) throw new Error('unavailable')
      if (op.element === 'person') return { ...op, revision, payload: draft as PersonDraft }
      if (op.element === 'thread') return { ...op, revision, payload: draft as ThreadDraft }
      return { ...op, revision, payload: draft as MembershipDraft }
    })
    .reverse()
}
