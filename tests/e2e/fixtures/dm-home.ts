import type { Page, Route } from '@playwright/test'

/**
 * RYT-255 SDK contract fixture: `get_dm_home` and `open_chronicle_session` (get_chronicle_live's
 * object plus `opened`) answered from memory,
 * with knobs to change the state mid-test, delay an answer (slow-network checks) or fail one.
 * Authorization, counts and idempotency are verified in tests/database/dm-command-centre.test.ts.
 *
 * identity.ts asks `dmHomeRoute` first. Without a server on the page `get_dm_home` answers an
 * established campaign with nothing waiting and the preparation card hidden, so specs that do
 * not install one see the landing as before; `open_chronicle_session` is left to other fixtures.
 */

type Json = Record<string, unknown>
export type DmHomeOrder = {
  id: string
  created_at: string
  kind: 'purchase' | 'sale'
  shop_id: string
  shop_name: string
  character_id: string
  character_name: string
  total: number
  line_count: number
  first_item: string | null
  first_item_translations: Record<string, { name: string; description?: string }> | null
  offered: boolean
}
export type DmHomePrep = {
  recorded: boolean
  hidden: boolean
  players: number
  storeroom_live: number
  encounters: number
  session_started: boolean
}
export type DmHomeState = {
  orders: DmHomeOrder[]
  /** Defaults to the number of orders. */
  orders_pending?: number
  proposals_pending: number
  invitations_pending: number
  unlinked_players: number
  prep: DmHomePrep
}
export type DmHomeSession = {
  id: string
  episode: number
  opened_at: string
  opened_by: { id: string; name: string | null } | null
  closed_at: string | null
  closed_by: { id: string; name: string | null } | null
  chapter_id: string | null
}
type Method = 'get_dm_home' | 'open_chronicle_session'

const established: DmHomeState = {
  orders: [],
  proposals_pending: 0,
  invitations_pending: 0,
  unlinked_players: 0,
  prep: {
    recorded: false,
    hidden: true,
    players: 3,
    storeroom_live: 12,
    encounters: 1,
    session_started: true,
  },
}
const answer = (state: DmHomeState) => ({
  ...state,
  orders: state.orders.slice(0, 5),
  orders_pending: state.orders_pending ?? state.orders.length,
})
const failure = (message: string) => ({ code: 'P0001', message, details: null, hint: null })

let orderSerial = 0
/** An order at the listed price (`offered: false`), as get_dm_home lists it. */
export function dmHomeOrder(over: Partial<DmHomeOrder> = {}): DmHomeOrder {
  orderSerial += 1
  return {
    id: `5d000000-0000-4000-8000-${String(orderSerial).padStart(12, '0')}`,
    created_at: new Date(Date.now() - 120_000).toISOString(),
    kind: 'purchase',
    shop_id: '5e000000-0000-4000-8000-000000000001',
    shop_name: 'La Lonja',
    character_id: '5f000000-0000-4000-8000-000000000001',
    character_name: 'Tomás',
    total: 100,
    line_count: 1,
    first_item: 'Poción de curación',
    first_item_translations: null,
    offered: false,
    ...over,
  }
}

const servers = new WeakMap<Page, ReturnType<typeof dmHomeServer>>()

export function dmHomeServer(
  initial: Partial<DmHomeState> = {},
  options: {
    /** Accounts answered `Forbidden` (a Player, an outsider). */
    forbidden?: string[]
    /** The episode a newly opened session gets. */
    nextEpisode?: number
    /** Called when a session opens, so the live fixture can serve it from get_chronicle_live. */
    onOpen?: (session: DmHomeSession) => void
  } = {},
) {
  let state: DmHomeState = {
    ...established,
    ...initial,
    prep: { ...established.prep, ...initial.prep },
  }
  let session: DmHomeSession | null = null
  const delays = new Map<Method, number>()
  const failures = new Map<Method, { message: string; times: number }>()
  const calls: { method: Method; body: Json }[] = []
  const forbidden = new Set(options.forbidden ?? [])

  const server = {
    install(page: Page) {
      servers.set(page, server)
    },
    calls,
    state: () => state,
    /** Changes what the next read answers (a Player ordered, a proposal arrived...). */
    set(patch: Partial<DmHomeState>) {
      state = { ...state, ...patch, prep: { ...state.prep, ...patch.prep } }
    },
    addOrder(order: DmHomeOrder = dmHomeOrder()) {
      state = { ...state, orders: [...state.orders, order], orders_pending: undefined }
      return order
    },
    /** The order was approved or refused (by this DM's RPC, served elsewhere, or another DM). */
    removeOrder(id: string) {
      state = {
        ...state,
        orders: state.orders.filter((o) => o.id !== id),
        orders_pending: undefined,
      }
    },
    /** Holds every answer of `method` for `ms` (0 clears it). */
    delay(method: Method, ms: number) {
      if (ms > 0) delays.set(method, ms)
      else delays.delete(method)
    },
    /** The next `times` calls of `method` fail with `message` ('Forbidden', 'unavailable'...). */
    fail(method: Method, message = 'unavailable', times = 1) {
      failures.set(method, { message, times })
    },
    session: () => session,
    /** The session a spec opened before the page loads (or another DM opened). */
    openSession(at = new Date().toISOString()) {
      session ??= {
        id: '7b000000-0000-4000-8000-0000000000aa',
        episode: options.nextEpisode ?? 1,
        opened_at: at,
        opened_by: null,
        closed_at: null,
        closed_by: null,
        chapter_id: null,
      }
      options.onOpen?.(session)
      return session
    },
    closeSession() {
      session = null
    },
    reply(method: Method, body: Json, actor: string): { data: unknown; status: number } {
      calls.push({ method, body })
      if (forbidden.has(actor)) return { data: failure('Forbidden'), status: 403 }
      const failing = failures.get(method)
      if (failing) {
        if (--failing.times <= 0) failures.delete(method)
        return { data: failure(failing.message), status: 400 }
      }
      if (method === 'get_dm_home') return { data: answer(state), status: 200 }
      // Idempotent: an open session is answered as is, with `opened` false.
      const opened = session === null
      const current = session ?? server.openSession()
      state = { ...state, prep: { ...state.prep, session_started: true } }
      const live = {
        now: new Date().toISOString(),
        dm: true,
        next_episode: current.episode + 1,
        session: current,
        notes: [],
        opened,
      }
      return { data: live, status: 200 }
    },
    delayOf: (method: Method) => delays.get(method) ?? 0,
  }
  return server
}

function actorOf(route: Route) {
  try {
    const token = route.request().headers().authorization!.split('.')[1]!
    return String(JSON.parse(Buffer.from(token, 'base64url').toString()).sub)
  } catch {
    return ''
  }
}

/** Answers the two RPCs when it owns them; false leaves the request to the next handler. */
export async function dmHomeRoute(page: Page, route: Route, method: string, body: Json) {
  if (method !== 'get_dm_home' && method !== 'open_chronicle_session') return false
  const server = servers.get(page)
  if (!server) {
    if (method !== 'get_dm_home') return false
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(answer(established)),
    })
    return true
  }
  const ms = server.delayOf(method)
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
  const { data, status } = server.reply(method, body, actorOf(route))
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
  return true
}
