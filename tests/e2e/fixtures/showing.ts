import type { Page } from '@playwright/test'
import type {
  DmShowsAnswer,
  MyShowRow,
  ShowKind,
  ShownFile,
  ShownRow,
  ShowWhat,
} from '../../../src/shared/api/show-functions.ts'

/**
 * RYT-266: what the DM shows, as the database answers it (contract in src/shared/api/show-functions.ts).
 * Nothing is shown until a spec asks for `showingFixture(page)`, after `identityFixture`, which also
 * brings the files: copies, uploads and the pictures themselves. One server may be handed to several
 * pages. Permissions, locks and limits are verified in tests/database/table-shows*.test.ts; this follows
 * the shapes and refusals the screens read.
 */
type Row = Record<string, unknown>
type Person = {
  id: string
  user_id: string | null
  name: string
  is_active: boolean
  absent?: boolean
  archived_at?: string | null
}
/** What the identity fixture hands over with each call. */
export type ShowingWorld = {
  actor: string
  campaignId: string
  campaign: string
  members: readonly { user_id: string; role: string }[]
  characters: readonly Person[]
  /** Players have Crónicas. */
  chronicles: boolean
}
export type ShowMethod =
  | 'show_to_table'
  | 'stop_showing'
  | 'remove_shown'
  | 'get_dm_shows'
  | 'get_my_shows'
  | 'mark_show'
  | 'get_table_show'
  | 'list_shown'
export const showingMethods: ReadonlySet<string> = new Set<ShowMethod>([
  'show_to_table',
  'stop_showing',
  'remove_shown',
  'get_dm_shows',
  'get_my_shows',
  'mark_show',
  'get_table_show',
  'list_shown',
])

type Holder = { opened: boolean; closed: boolean; over: boolean }
type Show = {
  id: string
  /** null: the campaign of the identity fixture. */
  campaign: { id: string; name: string } | null
  kind: ShowKind
  content: Record<string, string>
  label: string
  picture: ShownFile | null
  for_all: boolean
  keep: boolean
  by: string | null
  episode: { number: number; title: string } | null
  at: number
  ended: boolean
  people: Map<string, Holder>
  /** Put there by a spec for everybody: all the Players have it, whoever they are. */
  everyone: boolean
}
export type ShowSeed = {
  kind?: ShowKind
  content?: Record<string, string>
  label?: string
  /** true draws one of 1024 × 768; a picture always has one. */
  picture?: boolean | { width: number; height: number }
  /** Accounts; left out, everybody. */
  people?: readonly string[]
  /** Of those people, who has opened it, or closed it. */
  opened?: readonly string[]
  closed?: readonly string[]
  keep?: boolean
  /** Username of who shows it; null for a DM without one. */
  by?: string | null
  minutesAgo?: number
  /** Over: it is only in "Mostrado". */
  ended?: boolean
  episode?: { number: number; title: string }
  /** Of another campaign, where whoever asks is a Player. */
  campaign?: { id: string; name: string }
}
type Failure = {
  times: number
  message: string
  status: number
  /** It was done, and only the answer did not come. */
  lost: boolean
}

class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message)
}
const minute = 60_000
const hours = 4 * 60 * minute
const iso = (at: number) => new Date(at).toISOString()
const samples: Record<ShowKind, Record<string, string>> = {
  picture: { title: 'El faro, desde la barca', alt: 'Un faro apagado entre la niebla' },
  letter: {
    greeting: 'A quien lleve el farol de niebla:',
    body: 'El faro llevará tres noches a oscuras.\n\nBaja con la marea muerta.',
    signature: 'El farero',
  },
  note: { body: 'No bajéis por la escalera. Os esperan abajo.' },
  poster: {
    title: 'Se busca',
    who: 'al farero',
    body: 'Apagó el faro la noche del naufragio.',
    reward: '50 po',
    reward_for: 'a quien lo traiga vivo',
    signature: 'La guardia del puerto',
  },
  card: { title: 'Suena la campana', body: 'Tres golpes. Nadie tira de la cuerda.' },
}

export function showServer() {
  let shows: Show[] = []
  let dmName: string | null = 'Koka'
  let revision = 0
  const names = new Map<string, string>()
  const classes = new Map<string, string>()
  const calls: { method: string; body: Row; actor: string }[] = []
  const requests = new Map<string, string>()
  const failures = new Map<string, Failure>()
  const delays = new Map<string, number>()
  /** Files that arrived in `shown-pictures`; only those can be shown. */
  const files = new Set<string>()
  const copies: { from: { bucket: string; path: string }; to: string }[] = []
  const uploads: { path: string; type: string; body: Buffer }[] = []

  const characterOf = (w: ShowingWorld, userId: string) =>
    w.characters.find((c) => c.user_id === userId && !c.archived_at && c.is_active) ??
    w.characters.find((c) => c.user_id === userId && !c.archived_at && c.absent)
  const isDm = (w: ShowingWorld) => w.members.some((m) => m.user_id === w.actor && m.role === 'dm')
  const isPlayer = (w: ShowingWorld, userId: string) =>
    w.members.some((m) => m.user_id === userId && m.role === 'player')
  const canSee = (w: ShowingWorld, userId: string) =>
    isPlayer(w, userId) && !characterOf(w, userId)?.absent
  const nameOf = (w: ShowingWorld, userId: string) =>
    characterOf(w, userId)?.name ?? names.get(userId) ?? null
  const live = (show: Show) => !show.ended && show.at > Date.now() - hours
  const here = (show: Show, w: ShowingWorld) =>
    show.campaign === null || show.campaign.id === w.campaignId
  const reaches = (show: Show, w: ShowingWorld, userId: string) => {
    if (!live(show) || (here(show, w) && !canSee(w, userId))) return false
    const holder = show.people.get(userId)
    return holder ? !holder.over : show.for_all
  }
  const holders = (show: Show, w: ShowingWorld) =>
    w.members
      .filter(({ user_id }) => reaches(show, w, user_id))
      .map(({ user_id }) => ({
        user_id,
        state: show.people.get(user_id)?.opened ? ('open' as const) : ('waiting' as const),
      }))
  const peopleOf = (show: Show, w: ShowingWorld) => [
    ...new Set([
      ...(show.everyone ? w.members.map((m) => m.user_id).filter((id) => isPlayer(w, id)) : []),
      ...show.people.keys(),
    ]),
  ]
  const newest = () => [...shows].sort((a, b) => b.at - a.at)
  const base = (show: Show) => ({
    id: show.id,
    kind: show.kind,
    content: show.content,
    picture: show.picture,
    shown_at: iso(show.at),
  })
  const othersOf = (show: Show, w: ShowingWorld, viewer: string) => {
    if (show.for_all) return { others: [], more: 0 }
    const rest = [...show.people.keys()].filter((id) => id !== viewer)
    const known = rest.flatMap((id) => nameOf(w, id) ?? []).sort()
    const others = known.slice(0, 3)
    return { others, more: rest.length - others.length }
  }

  const dmState = (w: ShowingWorld): DmShowsAnswer => ({
    now: iso(Date.now()),
    live: newest()
      .filter((show) => here(show, w) && live(show))
      .map((show) => ({
        ...base(show),
        label: show.label,
        for_all: show.for_all,
        keep: show.keep,
        people: holders(show, w),
      }))
      .filter((show) => show.for_all || show.people.length > 0),
    players: w.members
      .filter(({ role }) => role === 'player')
      .map(({ user_id }) => {
        const character = characterOf(w, user_id)
        return {
          user_id,
          name: names.get(user_id) ?? null,
          character: character
            ? {
                id: character.id,
                name: character.name,
                class_key: classes.get(character.id) ?? null,
              }
            : null,
          absent: character?.absent ?? false,
        }
      }),
  })
  const mine = (w: ShowingWorld): MyShowRow[] =>
    newest()
      .filter((show) => reaches(show, w, w.actor))
      .map((show) => ({
        ...base(show),
        ...othersOf(show, w, w.actor),
        campaign_id: show.campaign?.id ?? w.campaignId,
        campaign: show.campaign?.name ?? w.campaign,
        by: show.by,
        for_all: show.for_all,
        until: iso(show.at + hours),
        opened: show.people.get(w.actor)?.opened ?? false,
        closed: show.people.get(w.actor)?.closed ?? false,
      }))
  const page = (w: ShowingWorld, body: Row) => {
    const dm = isDm(w)
    if (!dm && !(isPlayer(w, w.actor) && w.chronicles)) return refuse('Forbidden')
    const before = body.before_at ? Date.parse(String(body.before_at)) : Infinity
    const max = Number(body.max_rows ?? 60)
    const all = newest().filter(
      (show) =>
        here(show, w) &&
        show.at < before &&
        (dm || (show.keep && peopleOf(show, w).includes(w.actor))),
    )
    const items = all.slice(0, max).map((show): ShownRow => ({
      ...base(show),
      by: show.by,
      for_all: show.for_all,
      keep: show.keep,
      episode: show.episode,
      ...(dm
        ? {
            others: [],
            more: 0,
            label: show.label,
            people: peopleOf(show, w).map((user_id) => ({
              user_id,
              name: nameOf(w, user_id),
            })),
          }
        : othersOf(show, w, w.actor)),
    }))
    return { items, next_before: all.length > max ? items.at(-1)!.shown_at : null }
  }

  /** What these people had is over; what is left with nobody ends. */
  const replace = (ids: readonly string[] | null) => {
    for (const show of shows.filter((entry) => entry.campaign === null && live(entry))) {
      if (ids === null) {
        show.ended = true
        continue
      }
      for (const id of ids) {
        const holder = show.people.get(id)
        if (holder) holder.over = true
        else if (show.for_all) show.people.set(id, { opened: false, closed: false, over: true })
      }
      if (!show.for_all && [...show.people.values()].every(({ over }) => over)) show.ended = true
    }
  }
  const add = (show: Omit<Show, 'id' | 'people'>, people: readonly string[]) => {
    const made: Show = {
      ...show,
      id: crypto.randomUUID(),
      people: new Map(people.map((id) => [id, { opened: false, closed: false, over: false }])),
    }
    shows.push(made)
    revision += 1
    return made
  }
  const show = (w: ShowingWorld, body: Row) => {
    const what = body.what as ShowWhat
    const chosen = body.people as string[] | null
    const present = w.members.map(({ user_id }) => user_id).filter((id) => canSee(w, id))
    const former = 'again' in what ? shows.find(({ id }) => id === what.again) : null
    if (former === undefined) return refuse('Unavailable')
    if (!former && 'kind' in what && what.full_path !== null)
      for (const path of [what.full_path, what.thumb_path])
        if (path !== null && !files.has(path)) return refuse('Unavailable')
    if (chosen && (chosen.length === 0 || chosen.some((id) => !present.includes(id))))
      return refuse('People changed')
    const snapshot = former
      ? {
          kind: former.kind,
          content: former.content,
          label: former.label,
          picture: former.picture,
        }
      : 'kind' in what
        ? {
            kind: what.kind,
            content: what.content,
            label: what.label,
            picture:
              what.full_path === null
                ? null
                : {
                    full_path: what.full_path,
                    thumb_path: what.thumb_path,
                    width: what.width!,
                    height: what.height!,
                  },
          }
        : refuse('Invalid request')
    replace(chosen)
    add(
      {
        ...snapshot,
        campaign: null,
        for_all: chosen === null,
        keep: body.keep === true,
        by: dmName,
        episode: null,
        everyone: false,
        at: Math.max(Date.now(), ...shows.map(({ at }) => at + 1)),
        ended: false,
      },
      chosen ?? present,
    )
  }
  const mark = (w: ShowingWorld, id: string, userId: string, closed: boolean) => {
    const found = shows.find((entry) => entry.id === id)
    if (!found || !reaches(found, w, userId)) return refuse('Forbidden')
    const holder = found.people.get(userId) ?? { opened: false, closed: false, over: false }
    found.people.set(userId, { ...holder, opened: true, closed: holder.closed || closed })
    revision += 1
  }

  const run = (w: ShowingWorld, method: string, body: Row): unknown => {
    if (method === 'get_my_shows') return { now: iso(Date.now()), shows: mine(w) }
    if (method === 'mark_show') {
      mark(w, String(body.target_show), w.actor, body.closed === true)
      return null
    }
    if (method === 'get_table_show') {
      const found = newest().find(
        (entry) =>
          here(entry, w) && entry.for_all && live(entry) && (isDm(w) || reaches(entry, w, w.actor)),
      )
      return found ? { ...base(found), until: iso(found.at + hours) } : null
    }
    if (method === 'list_shown') return page(w, body)
    if (!isDm(w)) return refuse('Forbidden')
    if (method === 'show_to_table') {
      const id = String(body.request_id)
      const payload = JSON.stringify([w.actor, body])
      const prior = requests.get(id)
      if (prior !== undefined && prior !== payload) return refuse('Request mismatch')
      if (prior === undefined) {
        show(w, body)
        requests.set(id, payload)
      }
    }
    if (method === 'stop_showing' || method === 'remove_shown') {
      const target = body.target_show
      for (const entry of shows)
        if (entry.id === target || (target === null && method === 'stop_showing'))
          entry.ended = true
      if (method === 'remove_shown') shows = shows.filter(({ id }) => id !== target)
      revision += 1
      return null
    }
    return dmState(w)
  }

  const server = {
    calls,
    copies,
    uploads,
    sent: (method: ShowMethod) => calls.filter((call) => call.method === method),
    /** Something shown before the page opens, or by the DM while it is open. Answers its id. */
    put(seed: ShowSeed = {}) {
      const kind = seed.kind ?? (seed.picture ? 'picture' : 'note')
      const wanted = seed.picture || kind === 'picture'
      const size = typeof wanted === 'object' ? wanted : { width: 1024, height: 768 }
      const folder = `pre/20000000-0000-4000-8000-000000000001/${crypto.randomUUID()}`
      const at = Date.now() - (seed.minutesAgo ?? 0) * minute
      if (!seed.campaign && !seed.ended) replace(seed.people ?? null)
      const made = add(
        {
          campaign: seed.campaign ?? null,
          kind,
          content: { ...samples[kind], ...seed.content },
          label: seed.label ?? '',
          picture: wanted
            ? { full_path: `${folder}/full.webp`, thumb_path: `${folder}/thumb.webp`, ...size }
            : null,
          for_all: !seed.people,
          keep: seed.keep ?? true,
          by: seed.by === undefined ? dmName : seed.by,
          episode: seed.episode ?? null,
          at,
          ended: seed.ended ?? false,
          everyone: !seed.people,
        },
        seed.people ?? [...(seed.opened ?? []), ...(seed.closed ?? [])],
      )
      for (const id of [...(seed.opened ?? []), ...(seed.closed ?? [])])
        made.people.set(id, {
          opened: true,
          closed: seed.closed?.includes(id) ?? false,
          over: false,
        })
      return made.id
    },
    /** The DM stops one, or everything, from another device. */
    stop(id: string | null = null) {
      for (const entry of shows) if (id === null || entry.id === id) entry.ended = true
      revision += 1
    },
    /** The DM removes one from another device. */
    remove(id: string) {
      shows = shows.filter((entry) => entry.id !== id)
      revision += 1
    },
    /** Another Player opens it, or closes it, on their own phone. */
    open(id: string, userId: string, closed = false) {
      const holder = shows.find((entry) => entry.id === id)!.people
      holder.set(userId, { opened: true, closed, over: holder.get(userId)?.over ?? false })
      revision += 1
    },
    /** null: a DM without a username. */
    setDmName(name: string | null) {
      dmName = name
    },
    /** The username of a Player; read only for whoever has no character. */
    setUsername: (userId: string, name: string) => void names.set(userId, name),
    setClass: (characterId: string, key: string) => void classes.set(characterId, key),
    delay: (method: ShowMethod | 'copy' | 'upload', ms: number) => void delays.set(method, ms),
    delayFor: (method: string) => delays.get(method) ?? 0,
    /** The next calls fail. `Forbidden`, `People changed` and the rest are refusals of the server. */
    fail: (
      method: ShowMethod | 'copy' | 'upload' | 'picture',
      { times = 1, message = 'Service unavailable', status = 503, lost = false } = {},
    ) => void failures.set(method, { times, message, status, lost }),
    /** The failure that this call meets, if any is left. */
    failing(method: string) {
      const failure = failures.get(method)
      if (!failure || failure.times < 1) return null
      failure.times -= 1
      return failure
    },
    arrived: (path: string) => void files.add(path),
    sizeOf: (path: string) =>
      shows.find(({ picture }) => picture?.full_path === path || picture?.thumb_path === path)
        ?.picture ?? { width: 1024, height: 768 },
    /** The row to push on `show_signals` for one person: `realtime.push('show_signals', …)`. */
    signal: (userId: string, campaignId: string) => ({
      id: crypto.randomUUID(),
      user_id: userId,
      campaign_id: campaignId,
      revision,
      updated_at: iso(Date.now()),
    }),
    handle(method: string, body: Row, world: ShowingWorld): { data: unknown; status?: number } {
      calls.push({ method, body, actor: world.actor })
      const failure = server.failing(method)
      const failed = failure && { data: { message: failure.message }, status: failure.status }
      if (failed && !failure.lost) return failed
      try {
        const data = run(world, method, body)
        return failed ?? { data }
      } catch (error) {
        if (!(error instanceof Refusal)) throw error
        const forbidden = error.message === 'Forbidden'
        return {
          data: { code: forbidden ? '42501' : 'P0001', message: error.message },
          status: forbidden ? 403 : 400,
        }
      }
    },
  }
  return server
}
export type ShowServer = ReturnType<typeof showServer>
const servers = new WeakMap<Page, ShowServer>()
const serverOf = (page: Page) => {
  const server = servers.get(page) ?? showServer()
  servers.set(page, server)
  return server
}

/** The hook identity.ts calls for the eight functions. */
export async function showingRpc(
  page: Page,
  method: string,
  body: Row,
  world: ShowingWorld,
  respond: (data: unknown, status?: number) => Promise<void>,
) {
  const server = serverOf(page)
  const wait = server.delayFor(method)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  const reply = server.handle(method, body, world)
  return respond(reply.data, reply.status)
}

const storage = 'https://rytta-test.supabase.co/storage/v1/object'
/** A picture of its real size, so whole and enlarged can be measured. */
const drawing = ({ width, height }: { width: number; height: number }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#23394a"/><circle cx="50%" cy="40%" r="18%" fill="#e2b04a"/><rect y="75%" width="100%" height="25%" fill="#0f1c26"/></svg>`

/**
 * What the DM shows at this page's table, and its files. Call it after `identityFixture`; hand the
 * server of another page to share it.
 */
export async function showingFixture(page: Page, shared?: ShowServer) {
  if (shared) servers.set(page, shared)
  const server = serverOf(page)
  const sign = (path: string) => `/object/public-test/shown/${path}?token=fixture`
  await page.route(
    (url) =>
      url.href.startsWith(storage) &&
      /\/object\/(copy$|(.+\/)?shown(-pictures)?(\/|$))/.test(url.pathname),
    async (route) => {
      const request = route.request()
      const path = decodeURIComponent(new URL(request.url()).pathname.split('/object/')[1]!)
      const respond = (data: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
      const kind = path === 'copy' ? 'copy' : path.startsWith('public-test/') ? 'picture' : 'upload'
      if (path.startsWith('sign/')) {
        const { paths } = request.postDataJSON() as { paths?: string[] }
        return respond(
          paths
            ? paths.map((name) => ({ path: name, signedURL: sign(name), error: null }))
            : { signedURL: sign(path.split('shown-pictures/')[1]!) },
        )
      }
      const wait = server.delayFor(kind)
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
      const failure = server.failing(kind)
      if (failure) return respond({ message: failure.message }, failure.status)
      if (kind === 'picture')
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: drawing(server.sizeOf(path.split('/shown/')[1]!)),
        })
      if (kind === 'copy') {
        const copy = request.postDataJSON() as (typeof server.copies)[number]
        server.copies.push(copy)
        server.arrived(copy.to)
        return respond({ Key: `shown-pictures/${copy.to}` })
      }
      const name = path.split('shown-pictures/')[1]!
      server.uploads.push({
        path: name,
        type: request.headers()['content-type'] ?? '',
        body: request.postDataBuffer() ?? Buffer.alloc(0),
      })
      server.arrived(name)
      return respond({ Key: `shown-pictures/${name}` })
    },
  )
  return server
}
