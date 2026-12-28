import type { Page } from '@playwright/test'
import { andyId, celiaId, elenorId, gobtaId } from './chronicles.ts'
import {
  fixturePeople,
  fixtureThreads,
  fixtureZones,
} from '../../../src/features/chronicles/domain/orbit-layout.fixture.ts'

// RYT-214 SDK contract fixture: an in-memory map of threads mirroring what the map RPCs return to a
// DM (everything) and to a Player (nothing that names a DM-only person). Authorization, hidden
// elements, quotas and restore rules are verified in tests/database/chronicles-threads.test.ts.
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type Element = Json & { id: string; revision: number; updated_at: string; updated_by: Author }

const robId = '70000000-0000-4000-8000-000000000004'
const pina: Author = { id: '00000000-0000-4000-8000-0000000000a1', name: 'pina' }
const dmAuthor: Author = { id: '00000000-0000-4000-8000-0000000000a0', name: 'montufo' }
const raul: Author = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Raúl' }
const at = '2026-11-28T21:00:00Z'

export const kindIds = {
  family: '75000000-0000-4000-8000-000000000001',
  love: '75000000-0000-4000-8000-000000000002',
  alliance: '75000000-0000-4000-8000-000000000003',
  enmity: '75000000-0000-4000-8000-000000000004',
  pact: '75000000-0000-4000-8000-000000000005',
  plot: '75000000-0000-4000-8000-000000000006',
  opinion: '75000000-0000-4000-8000-000000000007',
}
export const threadIds = {
  celiaElenor: '76000000-0000-4000-8000-000000000001',
  andyElenor: '76000000-0000-4000-8000-000000000002',
  andyCelia: '76000000-0000-4000-8000-000000000003',
  celiaRob: '76000000-0000-4000-8000-000000000004',
  treaty: '76000000-0000-4000-8000-000000000005',
  gobtaCelia: '76000000-0000-4000-8000-000000000006',
}

const stamp = { updated_at: at, updated_by: dmAuthor, revision: 1 }
const kind = (
  id: string,
  name: string,
  colour: string,
  stroke: string,
  width: number,
  arrow: string,
  icon: string | null,
  position: number,
) => ({ id, name, colour, stroke, width, arrow, icon, position, ...stamp })
const thread = (
  id: string,
  from_person: string,
  to_person: string,
  kind_id: string,
  over: Json = {},
) => ({
  id,
  from_person,
  to_person,
  kind_id,
  motive: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  picture: null,
  dm_only: false,
  created_at: at,
  ...stamp,
  ...over,
})

function sample(): Record<'kinds' | 'threads' | 'stickies' | 'zones' | 'plots', Element[]> & {
  positions: Element[]
} {
  return {
    kinds: [
      kind(kindIds.family, 'Family', '#9fd0a8', 'solid', 2, 'none', 'link', 0),
      kind(kindIds.love, 'Love', '#f08aa8', 'solid', 2, 'end', 'heart', 1),
      kind(kindIds.alliance, 'Alliance', '#8fb6f0', 'solid', 2, 'both', 'handshake', 2),
      kind(kindIds.enmity, 'Enmity', '#f0705a', 'solid', 3, 'end', 'swords', 3),
      kind(kindIds.pact, 'Pact or debt', '#e8c46a', 'double', 2, 'none', 'scroll', 4),
      kind(kindIds.plot, 'Plot', '#c3a8ee', 'dotted', 2, 'end', 'eye', 5),
      kind(kindIds.opinion, 'Opinion', '#cbb699', 'dashed', 1, 'end', null, 6),
    ],
    threads: [
      thread(threadIds.celiaElenor, celiaId, elenorId, kindIds.enmity, {
        motive: 'Wants her crown',
      }),
      thread(threadIds.andyElenor, andyId, elenorId, kindIds.love, {
        motive: 'Promised to marry her',
        from_episode: 2,
        until_episode: 9,
      }),
      thread(threadIds.treaty, elenorId, andyId, kindIds.pact, {
        motive: 'Treaty of Orvannis',
        certainty: 'rumour',
        from_episode: 3,
        updated_by: pina,
      }),
      thread(threadIds.andyCelia, andyId, celiaId, kindIds.enmity, {
        motive: 'Goes after her',
        from_episode: 9,
      }),
      thread(threadIds.celiaRob, celiaId, robId, kindIds.plot, {
        motive: 'Built him',
        certainty: 'suspected',
        from_episode: 4,
        updated_by: raul,
      }),
      thread(threadIds.gobtaCelia, gobtaId, celiaId, kindIds.pact, {
        motive: 'Owes her a life',
        from_episode: 5,
      }),
    ],
    stickies: [
      {
        id: '77000000-0000-4000-8000-000000000001',
        person_id: celiaId,
        thread_id: null,
        x: -210,
        y: -150,
        colour: 'yellow',
        body: 'Isolde is her true name?',
        picture: null,
        folded: false,
        dm_only: false,
        ...stamp,
        updated_by: pina,
      },
    ],
    zones: [
      {
        id: '78000000-0000-4000-8000-000000000001',
        name: 'Eryndor',
        colour: '#8fb6f0',
        x: -60,
        y: -90,
        width: 560,
        height: 300,
        ...stamp,
      },
    ],
    plots: [
      {
        id: '79000000-0000-4000-8000-000000000001',
        body: 'Who sank the Gull?',
        people: [robId, andyId],
        from_episode: 6,
        closed_episode: null,
        x: 420,
        y: 380,
        dm_only: false,
        ...stamp,
      },
    ],
    positions: [
      { person_id: celiaId, x: 0, y: 0, ...stamp },
      { person_id: elenorId, x: 320, y: 10, ...stamp },
      { person_id: andyId, x: 660, y: 170, ...stamp },
      { person_id: robId, x: 60, y: 380, ...stamp },
      { person_id: gobtaId, x: -320, y: 150, ...stamp },
    ].map((p) => ({ ...p, id: p.person_id })),
  }
}

type Collection = 'kinds' | 'threads' | 'stickies' | 'zones' | 'plots'
const rpcCollection: Record<string, [Collection, string]> = {
  save_chronicle_kind: ['kinds', 'target_kind'],
  delete_chronicle_kind: ['kinds', 'target_kind'],
  save_chronicle_thread: ['threads', 'target_thread'],
  delete_chronicle_thread: ['threads', 'target_thread'],
  save_chronicle_sticky: ['stickies', 'target_sticky'],
  delete_chronicle_sticky: ['stickies', 'target_sticky'],
  save_chronicle_zone: ['zones', 'target_zone'],
  delete_chronicle_zone: ['zones', 'target_zone'],
  save_chronicle_plot: ['plots', 'target_plot'],
  delete_chronicle_plot: ['plots', 'target_plot'],
}
const historyKind: Record<Collection, string> = {
  kinds: 'kind',
  threads: 'thread',
  stickies: 'sticky',
  zones: 'zone',
  plots: 'plot',
}

/** The map of threads; `empty` has no positions, so the first read places people (H3). */
const personSizes: Record<string, number> = {}

export function mapServer(options: { dm?: boolean; stale?: boolean; empty?: boolean } = {}) {
  const dm = options.dm ?? false
  const me = dm ? dmAuthor : pina
  const calls: { method: string; body: Json }[] = []
  const data = sample()
  if (options.empty) data.positions = []
  const history: {
    id: number
    kind: string
    element: string
    action: string
    snapshot: Json
    author: Author
    at: string
  }[] = []
  const log = (kind: string, element: string, action: string, snapshot: Json) =>
    history.push({
      id: 10_000 + history.length + 1,
      kind,
      element,
      action,
      snapshot,
      author: me,
      at: new Date(Date.parse(at) + history.length * 60_000).toISOString(),
    })
  const hidden = (id: unknown) => !dm && id === gobtaId
  const visibleThread = (t: Json) =>
    !hidden(t.from_person) && !hidden(t.to_person) && (dm || !t.dm_only)
  const now = () => new Date().toISOString()
  const strip = (element: Json) => {
    const {
      id: _id,
      revision: _r,
      updated_at: _u,
      updated_by: _b,
      created_at: _c,
      ...rest
    } = element
    return rest
  }
  // A thread's or note's picture arrives as a reference; the fixture keeps the id only.
  const withPicture = (payload: Json) => {
    const { picture_id, ...rest } = payload
    return {
      ...rest,
      picture: picture_id
        ? {
            id: picture_id,
            thumb_path: `pre/x/${String(picture_id)}/thumb.webp`,
            full_path: `pre/x/${String(picture_id)}/full.webp`,
            caption: '',
            removed: false,
          }
        : null,
    }
  }

  // arrange_chronicle_map / undo_chronicle_arrangement: enough of the server's rules for the map's
  // tests (revisions, carry by the smallest zone holding an anchor, equal areas to the lower id, a
  // plot card in no zone following the zone of most of its people, notes following their person).
  // The rules themselves are verified in tests/database/chronicles-arrange.test.ts.
  type Kind = 'person' | 'zone' | 'plot' | 'sticky'
  type Change = {
    kind: Kind
    id: string
    before: Json
    after: Json
    revision: number
    /** The element did not exist before (a first placement): undoing removes it. */
    created?: boolean
  }
  const arrangements = new Map<string, Change[]>()
  const listOf = (kind: Kind) =>
    kind === 'person'
      ? data.positions
      : data[kind === 'zone' ? 'zones' : kind === 'plot' ? 'plots' : 'stickies']
  const idOf = (kind: Kind, element: Json) =>
    String(kind === 'person' ? element.person_id : element.id)
  const rectOf = (element: Json) => ({
    x: Number(element.x),
    y: Number(element.y),
    width: Number(element.width),
    height: Number(element.height),
  })
  // A person's mark is 44, 58 or 76 px by size (monogramSize); the sample people are all size 2.
  const markOf = (id: string) => {
    const size = personSizes[id] ?? 2
    return size <= 1 ? 44 : size >= 3 ? 76 : 58
  }
  const anchorOf = (kind: Kind, element: Json) => {
    const x = Number(element.x)
    const y = Number(element.y)
    return kind === 'person'
      ? { x: x + 66, y: y + markOf(String(element.person_id)) / 2 }
      : kind === 'plot'
        ? { x: x + 118, y: y + 40 }
        : { x: x + 80, y: y + 40 }
  }
  const holds = (zone: Json, point: { x: number; y: number }) => {
    const r = rectOf(zone)
    return point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height
  }
  const area = (zone: Json) => rectOf(zone).width * rectOf(zone).height
  /** Smaller zones first; equal areas by the lower id, as the server and zoneAt break ties. */
  const byAreaThenId = (a: Json, b: Json) =>
    area(a) - area(b) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)
  const smallest = (zones: Json[], point: { x: number; y: number }) =>
    zones.filter((z) => holds(z, point)).sort(byAreaThenId)[0]
  /** The zones a carry reads: a Player's visible elements go by the zones the Player sees. */
  const zonesSeen = (zones: Json[], visibleOnly: boolean) =>
    visibleOnly ? zones.filter((z) => !z.dm_only) : zones
  /**
   * The zone where most of a plot's people stand (each in the smallest zone holding their anchor,
   * before the call); ties to the smaller zone, then the lower id. Decided by the card, whoever
   * arranges: a card Players see counts only the people and zones Players see (gobtaId is the
   * DM-only person), so it lands in the same place for the DM and a Player.
   */
  const peopleZone = (zones: Json[], plot: Json) => {
    const cardVisible = !plot.dm_only
    const counts = new Map<string, { zone: Json; count: number }>()
    for (const id of new Set(plot.people as string[])) {
      if (cardVisible && id === gobtaId) continue
      const at = data.positions.find((p) => p.person_id === id)
      if (!at) continue
      const zone = smallest(zonesSeen(zones, cardVisible), anchorOf('person', at))
      if (!zone) continue
      const entry = counts.get(String(zone.id)) ?? { zone, count: 0 }
      entry.count++
      counts.set(String(zone.id), entry)
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || byAreaThenId(a.zone, b.zone))[0]
      ?.zone
  }
  const visible = (kind: Kind, element: Json) =>
    dm ||
    (kind === 'person'
      ? !hidden(element.person_id)
      : kind === 'sticky' || kind === 'plot'
        ? !element.dm_only
        : true)
  const answer = (id: string | null, changes: Change[]) => {
    const touched = (kind: Kind) =>
      changes
        .filter((c) => c.kind === kind)
        .map((c) => listOf(kind).find((e) => idOf(kind, e) === c.id)!)
        .filter((e) => e && visible(kind, e))
    return {
      arrangement: id,
      people: [
        ...touched('person').map(({ id: _id, ...p }) => p),
        ...changes
          .filter((c) => c.kind === 'person' && !listOf('person').some((e) => e.person_id === c.id))
          .filter((c) => visible('person', { person_id: c.id }))
          .map((c) => ({ person_id: c.id, removed: true })),
      ],
      zones: touched('zone'),
      plots: touched('plot'),
      stickies: touched('sticky'),
    }
  }
  /**
   * Applies the wanted positions (and sizes) element by element. Null when a revision is stale;
   * an empty list when nothing would move.
   */
  const arrange = (
    wanted: { kind: Kind; id: string; revision: number | null; to: Json; remove?: boolean }[],
  ): Change[] | null => {
    for (const w of wanted) {
      const current = listOf(w.kind).find((e) => idOf(w.kind, e) === w.id)
      if ((current?.revision ?? null) !== (w.revision ?? null)) return null
    }
    const changes: Change[] = []
    for (const w of wanted) {
      const list = listOf(w.kind)
      const at = list.findIndex((e) => idOf(w.kind, e) === w.id)
      const current = at < 0 ? undefined : list[at]
      if (w.remove) {
        if (at >= 0) list.splice(at, 1)
        changes.push({
          kind: w.kind,
          id: w.id,
          before: current ? { x: current.x, y: current.y } : {},
          after: {},
          revision: -1,
        })
        continue
      }
      const same = (['x', 'y', 'width', 'height'] as const).every(
        (key) => w.to[key] === undefined || w.to[key] === current?.[key],
      )
      if (current && same) continue
      const next = {
        ...(current ?? { id: w.id, person_id: w.id }),
        ...w.to,
        revision: (current?.revision ?? 0) + 1,
        updated_at: now(),
        updated_by: me,
      } as Element
      if (at < 0) list.push(next)
      else list[at] = next
      changes.push({
        kind: w.kind,
        id: w.id,
        before: current
          ? { x: current.x, y: current.y, width: current.width, height: current.height }
          : {},
        after: w.to,
        revision: next.revision,
        created: !current,
      })
    }
    return changes
  }
  const remember = (changes: Change[]) => {
    const id = crypto.randomUUID()
    arrangements.set(id, changes)
    return id
  }

  return {
    calls,
    data,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_map|save_chronicle_(kind|thread|sticky|zone|plot)|delete_chronicle_(kind|thread|sticky|zone|plot)|move_chronicle_people|arrange_chronicle_map|undo_chronicle_arrangement|list_chronicle_history|restore_chronicle_revision)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          const body = (route.request().postDataJSON() ?? {}) as Json
          const respond = (value: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
          if (
            method === 'restore_chronicle_revision' &&
            !history.some((h) => h.id === body.target_revision)
          )
            return route.fallback()
          if (
            method === 'list_chronicle_history' &&
            !Object.values(historyKind).includes(String(body.kind))
          )
            return route.fallback()
          calls.push({ method, body })
          if (method === 'get_chronicle_map')
            return respond({
              dm,
              revision: history.length,
              kinds: data.kinds,
              threads: data.threads.filter(visibleThread),
              stickies: data.stickies.filter((s) => dm || !s.dm_only),
              zones: data.zones.filter((z) => dm || !z.dm_only),
              plots: data.plots
                .filter((p) => dm || !p.dm_only)
                .map((p) => ({
                  ...p,
                  people: (p.people as string[]).filter((id) => !hidden(id)),
                })),
              positions: data.positions
                .filter((p) => !hidden(p.person_id))
                .map(({ id: _id, ...p }) => p),
            })
          if (options.stale && method !== 'list_chronicle_history')
            return respond({ message: 'Stale revision' }, 400)
          if (method === 'move_chronicle_people') {
            const moved: Json[] = []
            for (const item of body.payload as Json[]) {
              const current = data.positions.find((p) => p.person_id === item.person_id)
              if ((current?.revision ?? null) !== (item.revision ?? null))
                return respond({ message: 'Stale revision' }, 400)
              if (item.x === null) {
                data.positions = data.positions.filter((p) => p !== current)
                moved.push({ person_id: item.person_id, removed: true })
                continue
              }
              const saved = {
                id: String(item.person_id),
                person_id: item.person_id,
                x: item.x,
                y: item.y,
                revision: (current?.revision ?? 0) + 1,
                updated_at: now(),
                updated_by: me,
              }
              data.positions = [...data.positions.filter((p) => p !== current), saved]
              const { id: _id, ...json } = saved
              moved.push(json)
            }
            return respond(moved)
          }
          if (method === 'arrange_chronicle_map') {
            const payload = (body.payload ?? {}) as Record<string, Json[]>
            const old = data.zones.map((z) => ({ ...z }))
            const named = new Set<string>()
            const wanted: Parameters<typeof arrange>[0] = []
            const add = (kind: Kind, items: Json[] = [], key = 'id') => {
              for (const item of items) {
                const { revision, carry: _carry, [key]: id, ...to } = item
                named.add(`${kind}:${String(id)}`)
                wanted.push({
                  kind,
                  id: String(id),
                  revision: (revision ?? null) as number | null,
                  to,
                })
              }
            }
            add('person', payload.people, 'person_id')
            add('zone', payload.zones)
            add('plot', payload.plots)
            add('sticky', payload.stickies)
            const target = (kind: Kind, id: string) =>
              wanted.find((w) => w.kind === kind && w.id === id)
            // Carry: what stands in a moved zone follows it, hidden people included; a plot card
            // in no zone follows the zone of most of its people.
            const homeOf = (kind: Kind, element: Json) => {
              const visibleOnly = !dm && visible(kind, element)
              const anchor = anchorOf(kind, element)
              return (
                smallest(zonesSeen(old, visibleOnly), anchor) ??
                (kind === 'plot' ? peopleZone(old, element) : undefined)
              )
            }
            for (const item of payload.zones ?? []) {
              if (item.carry !== 'shift' && item.carry !== 'scale') continue
              const from = old.find((z) => z.id === item.id)
              if (!from) continue
              const a = rectOf(from)
              const b = rectOf(item)
              for (const kind of ['person', 'plot', 'sticky'] as const)
                for (const element of listOf(kind)) {
                  const id = idOf(kind, element)
                  if (named.has(`${kind}:${id}`)) continue
                  if (kind === 'sticky' && element.person_id) continue
                  const p = anchorOf(kind, element)
                  if (homeOf(kind, element)?.id !== item.id) continue
                  const dx =
                    item.carry === 'shift'
                      ? b.x - a.x
                      : b.x + ((p.x - a.x) / a.width) * b.width - p.x
                  const dy =
                    item.carry === 'shift'
                      ? b.y - a.y
                      : b.y + ((p.y - a.y) / a.height) * b.height - p.y
                  wanted.push({
                    kind,
                    id,
                    revision: element.revision as number,
                    to: { x: Number(element.x) + dx, y: Number(element.y) + dy },
                  })
                  named.add(`${kind}:${id}`)
                }
            }
            // A note on a person follows that person's final move.
            for (const sticky of data.stickies) {
              if (!sticky.person_id || named.has(`sticky:${sticky.id}`)) continue
              const moved = target('person', String(sticky.person_id))
              const was = data.positions.find((p) => p.person_id === sticky.person_id)
              if (!moved || !was) continue
              wanted.push({
                kind: 'sticky',
                id: String(sticky.id),
                revision: sticky.revision,
                to: {
                  x: Number(sticky.x) + Number(moved.to.x) - Number(was.x),
                  y: Number(sticky.y) + Number(moved.to.y) - Number(was.y),
                },
              })
            }
            const changes = arrange(wanted)
            if (!changes) return respond({ message: 'Stale revision' }, 400)
            return respond(answer(changes.length ? remember(changes) : null, changes))
          }
          if (method === 'undo_chronicle_arrangement') {
            const original = arrangements.get(String(body.target_arrangement))
            if (!original) return respond({ message: 'Unavailable' }, 404)
            // A Player's undo skips hidden elements changed since; a DM's is refused as a whole.
            const wanted = original
              .filter((c) => {
                if (dm || visible(c.kind, { person_id: c.id, dm_only: false })) return true
                const now = listOf(c.kind).find((e) => idOf(c.kind, e) === c.id)
                return now?.revision === c.revision
              })
              .map((c) => ({
                kind: c.kind,
                id: c.id,
                // A removed element comes back as a first placement.
                revision: c.revision === -1 ? null : c.revision,
                to: c.before,
                remove: c.created,
              }))
            const changes = arrange(wanted)
            if (!changes) return respond({ message: 'Stale revision' }, 400)
            return respond(answer(changes.length ? remember(changes) : null, changes))
          }
          if (method === 'list_chronicle_history')
            return respond(
              history
                .filter((h) => h.kind === body.kind && h.element === body.element)
                .reverse()
                .map((h) => ({
                  id: h.id,
                  action: h.action,
                  snapshot: h.snapshot,
                  author: h.author,
                  at: h.at,
                  dm_only: false,
                })),
            )
          if (method === 'restore_chronicle_revision') {
            const entry = history.find((h) => h.id === body.target_revision)!
            const key = (Object.keys(historyKind) as Collection[]).find(
              (k) => historyKind[k] === entry.kind,
            )!
            const current = data[key].find((x) => x.id === entry.element)
            const saved = {
              ...current,
              ...entry.snapshot,
              id: entry.element,
              revision: (current?.revision ?? 0) + 1,
              updated_at: now(),
              updated_by: me,
            } as Element
            data[key] = [...data[key].filter((x) => x.id !== entry.element), saved]
            log(entry.kind, entry.element, 'restore', entry.snapshot)
            return respond(saved)
          }
          const [key, arg] = rpcCollection[method]!
          const id = String(body[arg])
          const current = data[key].find((x) => x.id === id)
          if (method.startsWith('delete_')) {
            if (!current) return respond({ id, deleted: true })
            if (current.revision !== body.expected_revision)
              return respond({ message: 'Stale revision' }, 400)
            if (key === 'kinds') {
              const used = data.threads.filter((t) => t.kind_id === id)
              if (used.length > 0 && !body.move_to) return respond({ message: 'Kind in use' }, 400)
              data.threads = data.threads.map((t) =>
                t.kind_id === id ? { ...t, kind_id: body.move_to, revision: t.revision + 1 } : t,
              )
            }
            if (key === 'threads')
              data.stickies = data.stickies.map((s) =>
                s.thread_id === id ? { ...s, thread_id: null } : s,
              )
            data[key] = data[key].filter((x) => x.id !== id)
            log(historyKind[key], id, 'delete', strip(current))
            return respond({ id, deleted: true })
          }
          if ((current?.revision ?? null) !== (body.expected_revision ?? null))
            return respond({ message: 'Stale revision' }, 400)
          const payload = body.payload as Json
          if (
            key === 'kinds' &&
            data.kinds.some(
              (k) =>
                k.id !== id && String(k.name).toLowerCase() === String(payload.name).toLowerCase(),
            )
          )
            return respond({ message: 'Name taken' }, 400)
          const saved = {
            ...(current ?? { created_at: now() }),
            ...(key === 'threads' || key === 'stickies' ? withPicture(payload) : payload),
            id,
            revision: (current?.revision ?? 0) + 1,
            updated_at: now(),
            updated_by: me,
          } as Element
          data[key] = [...data[key].filter((x) => x.id !== id), saved]
          log(historyKind[key], id, current ? 'update' : 'create', strip(saved))
          return respond(saved)
        },
      )
    },
  }
}

/** A story the size of the owner's: six zones in two rows of three, 51 people (the party of eight
 * with their players) and their threads, and ten open plots. */
export function ownerStory(kinds: string[]) {
  const uuid = (prefix: string, n: number) =>
    `${prefix}000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const pid = (id: string) => `70000000-0000-4000-8000-${id.padStart(12, '0')}`
  const at = '2026-11-28T21:00:00Z'
  const stamp = {
    updated_at: at,
    updated_by: { id: '00000000-0000-4000-8000-0000000000a0', name: 'montufo' },
    revision: 1,
  }
  const colours = ['#8fb6f0', '#c3a8ee', '#e8c46a', '#f0705a', '#9fd0a8', '#cbb699']
  const [width, height, gap] = [760, 600, 120]
  const zones = fixtureZones.map((name, i) => ({
    id: uuid('78', i + 1),
    name,
    colour: colours[i],
    x: (i % 3) * (width + gap),
    y: Math.floor(i / 3) * (height + gap),
    width,
    height,
    ...stamp,
  }))
  const counters: Record<string, number> = {}
  const positions = fixturePeople.map(([id, , zone], n) => {
    const box = zones[fixtureZones.indexOf(zone)]!
    const k = (counters[zone] = (counters[zone] ?? -1) + 1)
    const jitter = (m: number) => ((n * 7919 + m * 104729) % 41) - 20
    return {
      id: pid(id),
      person_id: pid(id),
      x: box.x + 30 + (k % 4) * 175 + jitter(1),
      y: box.y + 60 + Math.floor(k / 4) * 130 + jitter(2),
      ...stamp,
    }
  })
  const threads = fixtureThreads.map(([a, b], i) => ({
    id: uuid('76', i + 1),
    from_person: pid(a),
    to_person: pid(b),
    kind_id: kinds[i % kinds.length]!,
    motive: '',
    certainty: 'confirmed',
    from_episode: 1,
    until_episode: null,
    picture: null,
    dm_only: false,
    created_at: at,
    ...stamp,
  }))
  const plots = Array.from({ length: 10 }, (_, i) => ({
    id: uuid('79', i + 1),
    body: `Plot ${i + 1}`,
    people: [0, 1, ...(i % 3 === 0 ? [2] : [])].map((v) =>
      pid(fixturePeople[(i * 5 + v * 3) % fixturePeople.length]![0]),
    ),
    from_episode: 1,
    closed_episode: null,
    x: (i % 5) * 300,
    y: -250 - (i % 2) * 120,
    dm_only: false,
    ...stamp,
  }))
  const party: Record<string, string> = {
    'Vera Sinhierro': 'Dani',
    Lilia: 'Ana',
    Bío: 'Raúl',
    Leovigildo: 'Leo',
    R0B3R: 'Raúl',
    'Serrano McQuinn': 'Pina',
    Vakkrak: 'Montu',
    Mauro: 'Enric',
  }
  const people = fixturePeople.map(([id, name, zone]) => ({
    id: pid(id),
    name,
    aliases: [],
    role: '',
    description: '',
    faction: zone,
    place: zone,
    played_by: zone === 'El grupo' ? (party[name] ?? 'X') : '',
    shape: 'circle',
    size: 2,
    first_episode: null,
    dm_only: false,
    archived: false,
    ...stamp,
    note: null,
    portrait: null,
    facts: [],
  }))
  return { zones, positions, threads, plots, people }
}

/**
 * RYT-274: the map groups people by faction. Each zone of a story becomes a faction of the same name
 * with whoever stands in it; one nobody stands in keeps a place of its own.
 */
export function factionsOf(
  data: Pick<ReturnType<typeof sample>, 'zones' | 'positions'>,
  dm = true,
) {
  const people: Json[] = []
  const memberships: Json[] = []
  const taken = new Set<string>()
  data.zones.forEach((zone, i) => {
    if (zone.dm_only && !dm) return
    const id = `7a000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`
    const box = zone as unknown as { x: number; y: number; width: number; height: number }
    people.push({
      id,
      name: zone.name,
      kind: 'faction',
      aliases: [],
      role: '',
      description: '',
      faction: '',
      place: '',
      played_by: '',
      shape: 'hexagon',
      size: 2,
      first_episode: null,
      dm_only: Boolean(zone.dm_only),
      archived: false,
      note: null,
      portrait: null,
      facts: [],
      ...stamp,
    })
    const members = data.positions.filter((at) => {
      const x = Number(at.x) + 66
      const y = Number(at.y) + 29
      return (
        (dm || at.person_id !== gobtaId) &&
        !taken.has(String(at.person_id)) &&
        x >= box.x &&
        x <= box.x + box.width &&
        y >= box.y &&
        y <= box.y + box.height
      )
    })
    for (const at of members) {
      taken.add(String(at.person_id))
      memberships.push({
        id: `7c000000-0000-4000-8000-${String(1000 + memberships.length).padStart(12, '0')}`,
        person_id: at.person_id,
        faction_id: id,
        from_episode: 1,
        until_episode: null,
        main: true,
        dm_only: false,
        ...stamp,
      })
    }
    if (members.length === 0 && !data.positions.some((at) => at.person_id === id))
      data.positions.push({
        id,
        person_id: id,
        x: box.x + box.width / 2 - 66,
        y: box.y + box.height / 2,
        ...stamp,
      } as never)
  })
  return { people, memberships }
}
