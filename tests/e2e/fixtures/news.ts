import type { Page } from '@playwright/test'

/**
 * RYT-254 SDK contract fixture: one Player's news in one campaign, as list_my_news, news_summary
 * and the three marks answer them, with the news_signals rows the realtime fixture delivers.
 * TEST DATA, never a real campaign. Authorization, folding per transaction and the observers are
 * verified in tests/database/player-news*.test.ts; this only follows the shapes the screens read.
 *
 * identity.ts hands every news RPC to `newsRpc`: without a server on the page the tray is empty
 * and the counts are zero, so other specs see the app as before.
 */

type Respond = (data: unknown, status?: number) => Promise<void>
type Pusher = {
  push: (table: string, row: Record<string, unknown>, type?: 'INSERT' | 'UPDATE') => unknown
}
type Kind =
  | 'kit_undone'
  | 'order_decided'
  | 'proposal_decided'
  | 'trade_ended'
  | 'trade_invited'
  | 'item_received'
  | 'item_removed'
  | 'gold_changed'
  | 'quest_revealed'
  | 'quest_changed'
  | 'shop_opened'
  | 'chronicle_revealed'
  | 'level_available'
  | 'rest_resolved'
  | 'stash_left'
type Module = 'inventory' | 'shops' | 'quests' | 'chronicles' | 'party'

type StoredNews = {
  id: string
  kind: Kind
  module: Module
  character_id: string | null
  character_name: string | null
  actor_name: string | null
  actor_role: 'dm' | 'player' | null
  subject_id: string | null
  subject: {
    title: string | null
    picture_path?: string | null
    entries?: { type: string; id: string; title: string }[]
    /** RYT-265: what the card of the stash paints. */
    things?: Record<string, unknown>[]
  } | null
  payload: Record<string, unknown>
  created_at: string
  updated_at: string
  session: { id: string; episode: number | null; opened_at: string } | null
  seen_at: string | null
  card_shown_at: string | null
  undone: boolean
  /** RYT-265: given while the character was absent. */
  away: boolean
}

export const newsMethods: ReadonlySet<string> = new Set([
  'list_my_news',
  'news_summary',
  'mark_news_seen',
  'mark_news_module_seen',
  'mark_news_card_shown',
])

const modules: Record<Kind, Module> = {
  kit_undone: 'inventory',
  order_decided: 'shops',
  proposal_decided: 'inventory',
  trade_ended: 'inventory',
  trade_invited: 'inventory',
  item_received: 'inventory',
  item_removed: 'inventory',
  gold_changed: 'inventory',
  quest_revealed: 'quests',
  quest_changed: 'quests',
  shop_opened: 'shops',
  chronicle_revealed: 'chronicles',
  level_available: 'party',
  rest_resolved: 'party',
  stash_left: 'inventory',
}

const day = 24 * 60 * 60 * 1000
const iso = (at: number) => new Date(at).toISOString()
const forbidden = {
  data: { code: '42501', message: 'Forbidden', details: null, hint: null },
  status: 403,
}

export type NewsServerOptions = {
  campaignId: string
  /** The Player whose tray this is; the DM (`dmId`) reads an empty tray and zero counts. */
  playerId: string
  dmId: string
  characterId?: string
  characterName?: string
  /** Who gives things by default (the DM's display name). */
  actorName?: string
}

export type Arrival = Partial<Omit<StoredNews, 'kind' | 'payload'>> & {
  payload?: Record<string, unknown>
  /** Milliseconds before now, for loot that arrived before the app started. */
  ago?: number
}

const servers = new WeakMap<Page, NewsServer>()

export function newsServer(options: NewsServerOptions) {
  const rows: StoredNews[] = []
  const reads = new Map<Module, string>()
  const pushers = new Set<Pusher>()
  const delays = new Map<string, number>()
  /** Every news RPC a page sent, in order (marks sent twice, nothing sent offline). */
  const calls: { method: string; body: Record<string, unknown>; at: number }[] = []
  let ids = 0
  let clock = 0
  const nextId = () => `c0000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
  /** Strictly increasing timestamps, so two arrivals in one millisecond still order. */
  const now = () => {
    clock = Math.max(clock + 1, Date.now())
    return clock
  }
  const defaults = (kind: Kind): Record<string, unknown> => {
    switch (kind) {
      case 'item_received':
        return {
          items: [
            {
              event_id: nextId(),
              item_id: nextId(),
              definition_id: null,
              name: 'Espada larga +1',
              quantity: 1,
            },
          ],
          more: 0,
          gold: null,
        }
      case 'item_removed':
        return {
          items: [{ event_id: nextId(), item_id: nextId(), name: 'Antorcha', quantity: -1 }],
        }
      case 'gold_changed':
        return {
          delta: 50,
          balance_after: 182,
          reason: 'Recompensa del alcalde',
          movement: 'award',
          group_id: nextId(),
        }
      case 'kit_undone':
        return { items_back: 3, gold_back: 10 }
      case 'order_decided':
        return {
          status: 'completed',
          order_kind: 'purchase',
          shop_name: 'La Forja',
          total: 25,
          refunded: null,
          dm_note: null,
        }
      case 'proposal_decided':
        return {
          status: 'accepted',
          proposal_kind: 'new',
          item_name: 'Amuleto',
          definition_id: null,
          dm_note: null,
        }
      case 'trade_ended':
        return {
          status: 'completed',
          trade_id: nextId(),
          partner_name: 'Iván',
          got: [{ name: 'Daga', quantity: 1 }],
          gold_in: 0,
          gold_out: 0,
        }
      case 'trade_invited':
        return { trade_id: nextId(), partner_name: 'Iván' }
      case 'chronicle_revealed':
        return { subjects: [{ type: 'person', id: nextId() }] }
      case 'level_available':
        return { level: 4 }
      case 'rest_resolved':
        return { rest_kind: 'long', status: 'done' }
      default:
        return {}
    }
  }
  const signal = () => {
    const row = {
      id: nextId(),
      user_id: options.playerId,
      campaign_id: options.campaignId,
      created_at: iso(Date.now()),
    }
    for (const pusher of pushers) pusher.push('news_signals', row, 'INSERT')
  }
  const cardPending = (row: StoredNews) =>
    (row.kind === 'item_received' || row.kind === 'stash_left') &&
    row.card_shown_at === null &&
    row.seen_at === null &&
    !row.undone
  /** The subject the SQL resolves at read time (titles, what the row opens). */
  const subjectOf = (
    kind: Kind,
    payload: Record<string, unknown>,
  ): Pick<StoredNews, 'subject_id' | 'subject'> => {
    const items = payload.items as { item_id?: string; name?: string }[] | undefined
    const subjects = payload.subjects as { type: string; id: string }[] | undefined
    switch (kind) {
      case 'item_received':
      case 'item_removed':
        return {
          subject_id: items?.[0]?.item_id ?? null,
          subject: { title: items?.[0]?.name ?? null, picture_path: null },
        }
      case 'quest_revealed':
      case 'quest_changed':
        return { subject_id: nextId(), subject: { title: 'El pozo seco' } }
      case 'shop_opened':
        return { subject_id: nextId(), subject: { title: 'La Forja', picture_path: null } }
      case 'chronicle_revealed':
        return {
          subject_id: subjects?.[0]?.id ?? null,
          subject: {
            title: 'Maese Orrin',
            entries: (subjects ?? []).map((entry) => ({ ...entry, title: 'Maese Orrin' })),
          },
        }
      case 'trade_ended':
      case 'trade_invited':
        return {
          subject_id: (payload.trade_id as string) ?? null,
          subject: { title: (payload.partner_name as string) ?? null },
        }
      case 'order_decided':
        return { subject_id: nextId(), subject: { title: (payload.shop_name as string) ?? null } }
      case 'proposal_decided':
        return {
          subject_id: nextId(),
          subject: { title: (payload.item_name as string) ?? null, picture_path: null },
        }
      case 'stash_left':
        return { subject_id: null, subject: { title: items?.[0]?.name ?? null, things: [] } }
      default:
        return { subject_id: options.characterId ?? null, subject: null }
    }
  }
  /** Party-wide kinds fold by subject while unseen (an edited quest is one row, moved up). */
  const foldsBySubject: readonly Kind[] = [
    'quest_revealed',
    'quest_changed',
    'shop_opened',
    'chronicle_revealed',
    'level_available',
    'rest_resolved',
  ]
  /** The server's release gate: rows written before it are never shown (empty until then). */
  let releasedAt = 0
  const visible = () =>
    rows
      .filter((row) => Date.parse(row.created_at) > Date.now() - 30 * day)
      .filter((row) => Date.parse(row.created_at) >= releasedAt)
      .sort(
        (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || b.id.localeCompare(a.id),
      )
  const out = (row: StoredNews) => ({
    id: row.id,
    kind: row.kind,
    module: row.module,
    character_id: row.character_id,
    character_name: row.character_name,
    actor_name: row.actor_name,
    actor_role: row.actor_role,
    subject_id: row.subject_id,
    subject: row.subject,
    payload: row.payload,
    created_at: row.created_at,
    updated_at: row.updated_at,
    session: row.session,
    seen: row.seen_at !== null,
    card_pending: cardPending(row),
    undone: row.undone,
    away: row.away,
  })
  const summary = () => {
    const live = visible().filter((row) => !row.undone)
    const unseen = live.filter((row) => row.seen_at === null)
    const dotted = new Set(
      live
        .filter((row) => {
          const read = reads.get(row.module)
          return !read || Date.parse(row.updated_at) > Date.parse(read)
        })
        .map((row) => row.module),
    )
    return {
      campaign_id: options.campaignId,
      unseen: unseen.length,
      modules: [...dotted],
      cards: live.filter(cardPending).length,
      latest_at: unseen[0]?.updated_at ?? null,
    }
  }
  const zeros = (campaignId: string) => ({
    campaign_id: campaignId,
    unseen: 0,
    modules: [],
    cards: 0,
    latest_at: null,
  })

  const server = {
    campaignId: options.campaignId,
    rows,
    calls,
    /** Serves this tray to a page; pass its realtime fixture so arrivals signal live. */
    install(page: Page, realtime?: Pusher) {
      servers.set(page, server)
      if (realtime) pushers.add(realtime)
    },
    /** Something reaches the Player now (or `ago` ms before); signals unless `quiet`. */
    arrive(kind: Kind, arrival: Arrival = {}, quiet = false) {
      const { ago, payload, ...fields } = arrival
      const at = iso(ago === undefined ? now() : Date.now() - ago)
      const full = { ...defaults(kind), ...payload }
      const subject = subjectOf(kind, full)
      const subjectId = fields.subject_id === undefined ? subject.subject_id : fields.subject_id
      const unseenTwin = foldsBySubject.includes(kind)
        ? rows.find(
            (entry) =>
              entry.seen_at === null &&
              entry.subject_id !== null &&
              entry.subject_id === subjectId &&
              foldsBySubject.includes(entry.kind),
          )
        : undefined
      if (unseenTwin && fields.subject_id !== undefined) {
        unseenTwin.kind = kind
        unseenTwin.payload = full
        unseenTwin.updated_at = at
        if (!quiet) signal()
        return unseenTwin
      }
      const row: StoredNews = {
        id: nextId(),
        kind,
        module: modules[kind],
        character_id: options.characterId ?? null,
        character_name: options.characterName ?? null,
        actor_name: options.actorName ?? 'Olga',
        actor_role: 'dm',
        ...subject,
        payload: full,
        created_at: at,
        updated_at: at,
        session: null,
        seen_at: null,
        card_shown_at: null,
        undone: false,
        away: false,
        ...(kind === 'stash_left' ? { character_id: null, character_name: null } : {}),
        ...fields,
      }
      rows.push(row)
      if (!quiet) signal()
      return row
    },
    /** A later write of the same event folds into an unseen row (it moves to the top). */
    fold(id: string, payload: Record<string, unknown> = {}) {
      const row = rows.find((entry) => entry.id === id)
      if (!row) throw new Error(`No news ${id}`)
      row.payload = { ...row.payload, ...payload }
      row.updated_at = iso(now())
      signal()
      return row
    },
    /** The DM undid the gift behind a row (Q4): it stays, struck through, and stops counting. */
    undo(id: string) {
      const row = rows.find((entry) => entry.id === id)
      if (!row) throw new Error(`No news ${id}`)
      row.undone = true
      signal()
    },
    /** Another device of the Player opened the tray. */
    markSeen(until = iso(Date.now())) {
      for (const row of rows)
        if (row.seen_at === null && Date.parse(row.updated_at) <= Date.parse(until))
          row.seen_at = iso(Date.now())
      signal()
    },
    /** Moves the release gate: what was written before `at` is no longer shown. */
    release(at = iso(Date.now())) {
      releasedAt = Date.parse(at)
    },
    /** Answers `method` (or every news RPC with '*') `ms` later; 0 removes the delay. */
    delay(ms: number, method = '*') {
      if (ms > 0) delays.set(method, ms)
      else delays.delete(method)
    },
    /** How many times a method was called. */
    count(method: string) {
      return calls.filter((call) => call.method === method).length
    },
    delayFor(method: string) {
      return delays.get(method) ?? delays.get('*') ?? 0
    },
    summary,
    handle(
      method: string,
      body: Record<string, unknown>,
      actor: string,
    ): { data: unknown; status?: number } {
      const player = actor === options.playerId
      const dm = actor === options.dmId
      const target = body.target_campaign as string | null | undefined
      if (method !== 'news_summary' || target != null) {
        if (target !== options.campaignId || (!player && !dm)) return forbidden
      }
      switch (method) {
        case 'list_my_news': {
          if (!player) return { data: { rows: [], next_before: null } }
          const before = typeof body.before_at === 'string' ? Date.parse(body.before_at) : Infinity
          const max = Math.min(Number(body.max_rows ?? 50), 50)
          const page = visible().filter((row) => Date.parse(row.updated_at) < before)
          const shown = page.slice(0, max)
          return {
            data: {
              rows: shown.map(out),
              next_before: page.length > max ? (shown.at(-1)?.updated_at ?? null) : null,
            },
          }
        }
        case 'news_summary':
          if (!player && !dm) return { data: [] }
          return { data: [player ? summary() : zeros(options.campaignId)] }
        case 'mark_news_seen': {
          if (!player) return { data: 0 }
          const until = Date.parse(String(body.shown_until))
          let marked = 0
          for (const row of rows)
            if (row.seen_at === null && Date.parse(row.updated_at) <= until) {
              row.seen_at = iso(Date.now())
              marked += 1
            }
          signal()
          return { data: marked }
        }
        case 'mark_news_module_seen':
          if (player) {
            reads.set(body.target_module as Module, iso(now()))
            signal()
          }
          return { data: null }
        case 'mark_news_card_shown': {
          if (player) {
            const wanted = new Set((body.news_ids as string[] | undefined) ?? [])
            for (const row of rows)
              if (wanted.has(row.id)) {
                row.card_shown_at ??= iso(Date.now())
                row.seen_at ??= iso(Date.now())
              }
            signal()
          }
          return { data: null }
        }
        default:
          return { data: null }
      }
    },
  }
  return server
}

export type NewsServer = ReturnType<typeof newsServer>

/**
 * The hook identity.ts calls for every news RPC. Without a server on the page: an empty tray and
 * zero counts (`news_summary` answers no campaign), marks accepted. With one: its answers, after
 * the delay a test set.
 */
export async function newsRpc(
  page: Page,
  method: string,
  body: Record<string, unknown>,
  actor: string,
  respond: Respond,
) {
  const server = servers.get(page)
  if (!server) {
    if (method === 'list_my_news') return respond({ rows: [], next_before: null })
    if (method === 'news_summary') return respond([])
    return respond(method === 'mark_news_seen' ? 0 : null)
  }
  server.calls.push({ method, body, at: Date.now() })
  const wait = server.delayFor(method)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  const reply = server.handle(method, body, actor)
  return respond(reply.data, reply.status)
}
