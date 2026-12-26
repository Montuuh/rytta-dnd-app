import { describe, expect, it } from 'vitest'
import type { Membership, Person } from './chronicle'
import {
  conversionOps,
  draftsOf,
  draftsOfOps,
  findConversion,
  groupEntries,
  groupOps,
  invertOps,
} from './faction-convert'
import { inheritedThreads } from './factions'
import type { Thread } from './threads'

// The production Astyr map on 17 December 2026, after its faction texts became factions: three
// bundles of copies from Evran, Gobta and Conga to every member of El grupo.
let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const party = id()
const [evran, gobta, conga, rose] = [id(), id(), id(), id()]
const spans = {
  leovigildo: [1, 9],
  robert: [1, 9],
  mauro: [1, null],
  serrano: [1, null],
  vakkrak: [1, null],
  bio: [6, null],
  lilia: [9, null],
  vera: [9, null],
} as const
type Member = keyof typeof spans
const ids = Object.fromEntries(Object.keys(spans).map((name) => [name, id()])) as Record<
  Member,
  string
>
const [service, pact, alliance, family] = [id(), id(), id(), id()]
const person = (over: Partial<Person>): Person => ({
  id: id(),
  name: 'Celia',
  kind: 'person',
  aliases: [],
  role: '',
  description: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  archived: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
  note: null,
  facts: [],
  portrait: null,
  ...over,
})

const thread = (
  from: string,
  to: string,
  kind: string,
  motive: string,
  start: number,
  until: number | null = null,
): Thread => ({
  id: id(),
  from_person: from,
  to_person: to,
  kind_id: kind,
  motive,
  certainty: 'confirmed',
  from_episode: start,
  until_episode: until,
  picture: null,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
})
const membership = (who: string, from: number, until: number | null = null): Membership => ({
  id: id(),
  person_id: who,
  faction_id: party,
  from_episode: from,
  until_episode: until,
  main: true,
  dm_only: false,
  revision: 1,
  updated_at: '2026-12-17T00:00:00Z',
  updated_by: null,
})
const people = [
  { id: party, kind: 'faction' as const },
  ...[evran, gobta, conga, rose, ...Object.values(ids)].map((p) => ({
    id: p,
    kind: 'person' as const,
  })),
]
const names = Object.keys(spans) as Member[]
const copies = [
  ...names.map((m) =>
    thread(evran, ids[m], service, 'Nos paga', Math.max(5, spans[m][0]), spans[m][1]),
  ),
  ...names.map((m) =>
    thread(
      gobta,
      ids[m],
      pact,
      'Juró seguirnos hasta la muerte',
      Math.max(3, spans[m][0]),
      spans[m][1],
    ),
  ),
  ...names
    .filter((m) => m !== 'serrano')
    .map((m) =>
      thread(
        conga,
        ids[m],
        alliance,
        'Socia en La Mano Hundida',
        Math.max(5, spans[m][0]),
        spans[m][1],
      ),
    ),
]
const serranos = thread(conga, ids.serrano, alliance, 'llevan juntos La Mano Hundida', 5)
const others = [
  serranos,
  thread(rose, ids.bio, family, 'lo crió', 6),
  thread(ids.bio, evran, alliance, 'quiere aprender de él', 6),
]
const threads = [...copies, ...others]
// The conversion migration starts each membership at the person's first episode, with no end.
const migrated = names.map((m) => membership(ids[m], spans[m][0]))

describe('converting repeated threads into faction threads (RYT-240)', () => {
  it('finds the three Astyr bundles and the memberships they need', () => {
    const plan = findConversion(threads, migrated, people)
    expect(
      plan.bundles.map((b) => [b.other_id, b.removed.length, b.from_episode, b.until_episode]),
    ).toEqual([
      [evran, 8, 5, null],
      [gobta, 8, 3, null],
      [conga, 7, 5, null],
    ])
    expect(plan.bundles.every((b) => b.toFaction && b.faction_id === party)).toBe(true)
    expect(plan.before).toBe(26)
    expect(plan.after).toBe(26 - 23 + 3)
    // Serrano keeps his own thread with Conga.
    expect(plan.bundles[2]!.kept.map((t) => t.id)).toEqual([serranos.id])
    expect(
      plan.memberships.map((p) => [p.person_id, p.from_episode, p.until_episode, p.membership?.id]),
    ).toEqual([
      [ids.leovigildo, 1, 9, migrated[0]!.id],
      [ids.robert, 1, 9, migrated[1]!.id],
    ])
  })

  it('gives back exactly the threads it removes', () => {
    const plan = findConversion(threads, migrated, people)
    const after = migrated.map((m) => {
      const p = plan.memberships.find((x) => x.membership?.id === m.id)
      return p ? { ...m, until_episode: p.until_episode } : m
    })
    const kept = threads.filter((t) => !plan.bundles.some((b) => b.removed.includes(t)))
    const added = plan.bundles.map((b) =>
      thread(b.other_id, party, b.kind_id, b.motive, b.from_episode, b.until_episode),
    )
    const got = inheritedThreads([...kept, ...added], after, people)
    expect(
      got.map((t) => [t.other_id, t.person_id, t.from_episode, t.until_episode]).sort(),
    ).toEqual(
      copies.map((t) => [t.from_person, t.to_person, t.from_episode, t.until_episode]).sort(),
    )
  })

  it('deduces when each member joined from the threads themselves', () => {
    const fromOne = names.map((m) => membership(ids[m], 1))
    const plan = findConversion(threads, fromOne, people)
    expect(plan.bundles).toHaveLength(3)
    const byPerson = new Map(
      plan.memberships.map((p) => [p.person_id, [p.from_episode, p.until_episode]]),
    )
    expect(byPerson.get(ids.bio)).toEqual([6, null])
    expect(byPerson.get(ids.lilia)).toEqual([9, null])
    expect(byPerson.get(ids.vera)).toEqual([9, null])
    expect(byPerson.get(ids.leovigildo)).toEqual([1, 9])
    expect(byPerson.has(ids.vakkrak)).toBe(false)
  })

  it('leaves a bundle that would give a member a thread they never had', () => {
    // Mauro has no thread from Evran: one faction thread would hand him one.
    const withoutMauro = threads.filter(
      (t) => !(t.from_person === evran && t.to_person === ids.mauro),
    )
    const plan = findConversion(withoutMauro, migrated, people)
    expect(plan.bundles.map((b) => b.other_id)).toEqual([gobta, conga])
  })

  it('keeps a noted thread as an exception, and a hidden copy Players would read as new', () => {
    const noted = copies[0]!
    const plan = findConversion(threads, migrated, people, { stickies: [{ thread_id: noted.id }] })
    // The noted copy stays as an exception; the other seven still become one thread.
    const fromEvran = plan.bundles.find((b) => b.other_id === evran)!
    expect(fromEvran.removed).toHaveLength(7)
    expect(fromEvran.kept.map((t) => t.id)).toEqual([noted.id])
    const hidden = threads.map((t) =>
      t.from_person === gobta && t.to_person === ids.vera ? { ...t, dm_only: true } : t,
    )
    expect(
      findConversion(hidden, migrated, people, {
        secret: { people: new Set(), kinds: new Set() },
      }).bundles.map((b) => b.other_id),
    ).toEqual([evran, conga])
  })

  it('offers group entries one by one', () => {
    const cast = [
      person({ name: 'El consejo de nobles' }),
      person({ name: 'Los cuervos' }),
      person({ name: 'Pin y Pon' }),
      person({ name: 'Rose' }),
      person({ name: 'Las sirenas', archived: true }),
      person({ name: 'El grupo', kind: 'faction' }),
    ]
    expect(groupEntries(cast).map((p) => p.name)).toEqual([
      'El consejo de nobles',
      'Los cuervos',
      'Pin y Pon',
    ])
  })

  it('converts only the bundles the reader keeps', () => {
    const all = findConversion(threads, migrated, people)
    const plan = findConversion(threads, migrated, people, { only: new Set([all.bundles[1]!.key]) })
    expect(plan.bundles.map((b) => b.other_id)).toEqual([gobta])
    expect(plan.after).toBe(26 - 8 + 1)
  })

  it('writes one batch and undoes it with the inverse one, and redoes it again', () => {
    const plan = findConversion(threads, migrated, people)
    let next = 0
    const ops = conversionOps(
      plan,
      () => `10000000-0000-4000-8000-${String(++next).padStart(12, '0')}`,
    )
    expect(ops.filter((op) => op.element === 'membership')).toHaveLength(2)
    expect(ops.filter((op) => op.element === 'thread' && op.action === 'save')).toHaveLength(3)
    expect(ops.filter((op) => op.action === 'delete')).toHaveLength(23)
    const answers = ops.map((op) =>
      op.action === 'delete'
        ? { id: op.id, deleted: true }
        : { id: op.id, revision: (op.revision ?? 0) + 1 },
    )
    const prior = draftsOf({ threads, memberships: migrated, people: [] })
    const back = invertOps(ops, answers, prior)
    expect(back).toHaveLength(ops.length)
    // Last in, first out: the copies come back first, the memberships last.
    expect(back[0]).toMatchObject({ element: 'thread', action: 'save', revision: null })
    expect(back.at(-1)).toMatchObject({
      element: 'membership',
      action: 'save',
      revision: 2,
      payload: { until_episode: null },
    })
    const created = ops.find((op) => op.action === 'save' && op.element === 'thread')!
    expect(back.find((op) => op.id === created.id)).toMatchObject({ action: 'delete', revision: 1 })
    // Redo: the inverse of the undo writes the conversion again.
    const backAnswers = back.map((op) =>
      op.action === 'delete'
        ? { id: op.id, deleted: true }
        : { id: op.id, revision: (op.revision ?? 0) + 1 },
    )
    const again = invertOps(back, backAnswers, draftsOfOps(ops))
    expect(again.map((op) => [op.element, op.action, op.id])).toEqual(
      ops.map((op) => [op.element, op.action, op.id]),
    )
  })

  it('turns a group entry into a faction after it leaves its factions', () => {
    const council = person({ name: 'El consejo de nobles' })
    const inCourt = { ...membership(council.id, 4), faction_id: id() }
    const ops = groupOps(council, [inCourt, migrated[0]!])
    expect(ops.map((op) => [op.element, op.action])).toEqual([
      ['membership', 'delete'],
      ['person', 'save'],
    ])
    expect(ops[1]).toMatchObject({ payload: { kind: 'faction', name: 'El consejo de nobles' } })
    const back = invertOps(
      ops,
      [
        { id: inCourt.id, deleted: true },
        { id: council.id, revision: 2 },
      ],
      draftsOf({ threads: [], memberships: [inCourt], people: [council] }),
    )
    expect(back.map((op) => [op.element, op.action])).toEqual([
      ['person', 'save'],
      ['membership', 'save'],
    ])
    expect(back[0]).toMatchObject({ revision: 2, payload: { kind: 'person' } })
  })
})
