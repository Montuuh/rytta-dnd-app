import type { Page } from '@playwright/test'
import { andyId, celiaId, elenorId, gobtaId } from './chronicles.ts'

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

  return {
    calls,
    data,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_map|save_chronicle_(kind|thread|sticky|zone|plot)|delete_chronicle_(kind|thread|sticky|zone|plot)|move_chronicle_people|list_chronicle_history|restore_chronicle_revision)$/,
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
              zones: data.zones,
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
