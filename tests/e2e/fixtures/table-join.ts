import type { Page } from '@playwright/test'

/**
 * RYT-245 SDK contract fixture: one table code, its join requests, the failed attempts and the
 * realtime signals, shared by every page installed on it (a Player and, later, the DM). It follows
 * the SQL contract the screens rely on (statuses, errors, attempt limits, the code generation a
 * refusal belongs to); authorization and atomicity are verified in tests/database/table-join.test.ts.
 *
 * identity.ts asks `tableJoinRpc` first for every RPC: without a server on the page it only
 * answers `my_join_requests` (nothing waiting), so other specs see the hub as before.
 */

type RequestStatus = 'pending' | 'accepted' | 'refused' | 'withdrawn' | 'lapsed'
type JoinRequest = {
  id: string
  user_id: string
  status: RequestStatus
  generation: number
  created_at: string
  expires_at: string
  decided_at: string | null
  revision: number
}
type Answer = { data: unknown; status?: number }
type Pusher = { push: (table: string, row: Record<string, unknown>) => unknown }

const alphabet = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
const wellFormed = new RegExp(`^[${alphabet}]{6}$`)
const iso = (at: number) => new Date(at).toISOString()
const day = 24 * 60 * 60 * 1000
const failure = (message: string, code = 'P0001'): Answer => ({
  data: { code, message, details: null, hint: null },
  status: 400,
})

export type TableJoinOptions = {
  /** The table behind the code; its row in list_my_campaigns stays hidden until the Player joins. */
  campaignId: string
  campaignName: string
  /** The Player who asks; other accounts are treated as the table's DM (`dmId`). */
  playerId: string
  dmId: string
  /** Who the preview names (default: one DM and two Players, as in the I3 mockup). */
  dmNames?: string[]
  memberNames?: string[]
  memberCount?: number
  /** The requester as the DM sees them. */
  playerName?: string
  playerEmail?: string
  code?: string
  /** The Player already holds a pending email invitation to this table (J2: joins at once). */
  invited?: boolean
  /** The Player is already a member. */
  member?: boolean
  /** No seat left (J4: checked on request and on accept). */
  full?: boolean
  /** Failed lookups allowed per hour before "Too many attempts" (the SQL default is 10). */
  failuresPerHour?: number
  /** More accounts that may ask to join (the DM's side: several people at the table). */
  others?: { id: string; name: string; email?: string }[]
  /** Seats left (J4): accepting past them answers "Member limit". Unlimited when left out. */
  seats?: number
}

const servers = new WeakMap<Page, ReturnType<typeof tableJoinServer>>()

export function tableJoinServer(options: TableJoinOptions) {
  let code = options.code ?? 'K7M2QX'
  let generation = 1
  let joined = Boolean(options.member)
  let invited = Boolean(options.invited)
  let full = Boolean(options.full)
  let failures = 0
  let ids = 0
  let seats = options.seats ?? Number.POSITIVE_INFINITY
  const others = new Map((options.others ?? []).map((other) => [other.id, other]))
  const nameOf = (userId: string) => others.get(userId)?.name ?? options.playerName ?? 'Lucía'
  const emailOf = (userId: string) => {
    const other = others.get(userId)
    if (other)
      return (
        other.email ??
        `${other.name
          .normalize('NFD')
          .replace(/[^A-Za-z]/g, '')
          .toLowerCase()}@example.com`
      )
    return options.playerEmail ?? 'player@example.com'
  }
  const limit = options.failuresPerHour ?? 10
  const requests: JoinRequest[] = []
  const pushers = new Set<Pusher>()
  /** Every join RPC a page sent, in order (to prove that nothing was sent offline). */
  const calls: { method: string; body: Record<string, unknown> }[] = []
  const codeExpiresAt = () => iso(Date.now() + 7 * day)
  const nextId = () => `a0000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
  const waitingOf = (userId: string) =>
    requests.find(
      (r) =>
        r.user_id === userId && r.status === 'pending' && Date.parse(r.expires_at) > Date.now(),
    )
  const pending = () => waitingOf(options.playerId)
  const signal = (request: JoinRequest) => {
    request.revision += 1
    const row = {
      request_id: request.id,
      campaign_id: options.campaignId,
      user_id: request.user_id,
      status: request.status,
      revision: request.revision,
      updated_at: iso(Date.now()),
    }
    for (const pusher of pushers) pusher.push('join_request_signals', row)
  }
  const decide = (request: JoinRequest, status: 'accepted' | 'refused') => {
    request.status = status
    request.decided_at = iso(Date.now())
    if (status === 'accepted') {
      if (request.user_id === options.playerId) joined = true
      seats -= 1
    }
    signal(request)
    return request
  }
  /** Where an asking account stands with the table (private.join_state). */
  const standing = (actor = options.playerId): Record<string, unknown> => {
    const player = actor === options.playerId
    if (player ? joined : requests.some((r) => r.user_id === actor && r.status === 'accepted'))
      return { status: 'member' }
    if (player && invited)
      return { status: 'invited', invitation_id: 'b0000000-0000-4000-8000-000000000001' }
    const waiting = waitingOf(actor)
    if (waiting) return { status: 'pending', request_id: waiting.id }
    if (
      requests.some(
        (r) => r.user_id === actor && r.status === 'refused' && r.generation === generation,
      )
    )
      return { status: 'refused' }
    if (full) return { status: 'full' }
    return { status: 'open' }
  }
  /** The rate check and the lookup shared by preview and request; a miss counts as a failure. */
  const lookup = (raw: unknown): Answer | 'match' | 'miss' => {
    const typed = String(raw ?? '')
      .replace(/[\s-]+/g, '')
      .toUpperCase()
    if (!wellFormed.test(typed)) return failure('Invalid code', '22023')
    if (failures >= limit) return failure('Too many attempts')
    if (typed !== code) {
      failures += 1
      return 'miss'
    }
    return 'match'
  }

  const server = {
    tableId: options.campaignId,
    playerId: options.playerId,
    calls,
    requests,
    code: () => code,
    generation: () => generation,
    failures: () => failures,
    joined: () => joined,
    /** Accounts let in so far, in order (for the DM's member list). */
    admitted: () =>
      requests
        .filter((r) => r.status === 'accepted')
        .map((r) => ({
          user_id: r.user_id,
          display_name: nameOf(r.user_id),
          email: emailOf(r.user_id),
        })),
    /** Someone at the table asks to join with the code, as their own page would. */
    ask(userId: string) {
      return server.handle('request_campaign_join', { join_code: code }, userId)
    },
    /** Serves this table to a page; pass its realtime fixture so decisions arrive live. */
    install(page: Page, realtime?: Pusher) {
      servers.set(page, server)
      if (realtime) pushers.add(realtime)
    },
    /** The DM lets the waiting Player in. */
    accept() {
      const waiting = pending()
      if (!waiting) throw new Error('No request is waiting')
      return decide(waiting, 'accepted')
    },
    /** The DM refuses the waiting Player (J1: until the code is renewed). */
    refuse() {
      const waiting = pending()
      if (!waiting) throw new Error('No request is waiting')
      return decide(waiting, 'refused')
    },
    /** The DM renews the code: the old one reads `unknown`, waiting requests stay (J7). */
    renew(next = 'P4N 8TW') {
      code = next.replace(/\s/g, '')
      generation += 1
      return code
    },
    /** The table has no seat left, or one again. */
    fill(isFull = true) {
      full = isFull
      seats = isFull ? 0 : (options.seats ?? Number.POSITIVE_INFINITY)
    },
    /** A waiting request lapses (J3: 48 hours without an answer). */
    lapse() {
      const waiting = pending()
      if (!waiting) throw new Error('No request is waiting')
      waiting.expires_at = iso(Date.now() - 1000)
      signal(waiting)
    },
    handle(method: string, body: Record<string, unknown>, actor: string): Answer | undefined {
      const player = actor === options.playerId || others.has(actor)
      const dm = actor === options.dmId
      switch (method) {
        case 'preview_campaign_join': {
          calls.push({ method, body })
          if (!player && !dm) return failure('Forbidden', '42501')
          const found = lookup(body.join_code)
          if (found === 'miss') return { data: { status: 'unknown' } }
          if (found !== 'match') return found
          return {
            data: {
              campaign_id: options.campaignId,
              campaign_name: options.campaignName,
              dm_names: options.dmNames ?? ['Enric'],
              member_names: options.memberNames ?? ['Marta', 'Iván'],
              member_count: options.memberCount ?? 3,
              request_id: null,
              invitation_id: null,
              ...(dm ? { status: 'member' } : standing(actor)),
            },
          }
        }
        case 'request_campaign_join': {
          calls.push({ method, body })
          if (!player && !dm) return failure('Forbidden', '42501')
          const found = lookup(body.join_code)
          if (found === 'miss')
            return { data: { status: 'unknown', campaign_id: null, request_id: null } }
          if (found !== 'match') return found
          const at = { campaign_id: options.campaignId, request_id: null }
          if (dm) return { data: { status: 'member', ...at } }
          const state = standing(actor)
          if (state.status === 'invited') {
            invited = false
            joined = true
            return { data: { status: 'member', ...at } }
          }
          if (state.status === 'pending')
            return { data: { status: 'pending', ...at, request_id: state.request_id } }
          if (state.status !== 'open') return { data: { ...at, status: state.status } }
          for (const old of requests.filter((r) => r.user_id === actor && r.status === 'pending')) {
            old.status = 'lapsed'
            signal(old)
          }
          const now = Date.now()
          const request: JoinRequest = {
            id: nextId(),
            user_id: actor,
            status: 'pending',
            generation,
            created_at: iso(now),
            expires_at: iso(now + 2 * day),
            decided_at: null,
            revision: 0,
          }
          requests.push(request)
          signal(request)
          return { data: { status: 'pending', ...at, request_id: request.id } }
        }
        case 'withdraw_campaign_join': {
          calls.push({ method, body })
          const request = requests.find((r) => r.id === body.join_request_id && r.user_id === actor)
          if (!request) return failure('Request unavailable', '42501')
          if (request.status === 'pending') {
            request.status = 'withdrawn'
            request.decided_at = iso(Date.now())
            signal(request)
          }
          return { data: null }
        }
        case 'my_join_requests':
          return {
            data: requests
              .filter((r) => r.user_id === actor && r.status !== 'withdrawn')
              .map((r) => ({
                id: r.id,
                campaign_id: options.campaignId,
                campaign_name: options.campaignName,
                // RYT-260: the DM's username, null without one.
                dm_name: (options.dmNames ?? ['Enric'])[0] ?? null,
                status:
                  r.status === 'pending' && Date.parse(r.expires_at) <= Date.now()
                    ? 'lapsed'
                    : r.status,
                created_at: r.created_at,
                expires_at: r.expires_at,
              })),
          }
        case 'ensure_campaign_join_code':
        case 'renew_campaign_join_code': {
          calls.push({ method, body })
          if (!dm || body.target_campaign !== options.campaignId)
            return failure('Forbidden', '42501')
          if (method === 'renew_campaign_join_code' && body.expected_generation === generation) {
            const fresh = Array.from(
              { length: 6 },
              (_, at) => alphabet[(generation * 7 + at * 11) % alphabet.length],
            ).join('')
            server.renew(fresh)
          }
          return { data: [{ code, expires_at: codeExpiresAt(), generation }] }
        }
        case 'list_campaign_join_requests': {
          if (!dm || body.target_campaign !== options.campaignId)
            return failure('Forbidden', '42501')
          const recent = Date.now() - 12 * 60 * 60 * 1000
          return {
            data: requests
              .filter(
                (r) =>
                  (r.status === 'pending' && Date.parse(r.expires_at) > Date.now()) ||
                  (body.include_recent === true &&
                    r.status === 'accepted' &&
                    Date.parse(r.decided_at ?? '') > recent),
              )
              .map((r) => ({
                id: r.id,
                user_id: r.user_id,
                display_name: nameOf(r.user_id),
                email: emailOf(r.user_id),
                status: r.status,
                created_at: r.created_at,
                decided_at: r.decided_at,
              })),
          }
        }
        case 'decide_campaign_join': {
          calls.push({ method, body })
          const request = requests.find((r) => r.id === body.join_request_id)
          if (!request) return failure('Request unavailable', '42501')
          if (!dm) return failure('Forbidden', '42501')
          const wanted = body.accept === true ? 'accepted' : 'refused'
          const answer = { campaign_id: options.campaignId, user_id: request.user_id }
          if (request.status === wanted) return { data: { status: wanted, ...answer } }
          if (request.status !== 'pending' || Date.parse(request.expires_at) <= Date.now())
            return failure('Request unavailable', '42501')
          if (wanted === 'accepted' && (full || seats <= 0)) return failure('Member limit')
          decide(request, wanted)
          return { data: { status: wanted, ...answer } }
        }
        case 'decide_all_campaign_joins': {
          calls.push({ method, body })
          if (!dm || body.target_campaign !== options.campaignId)
            return failure('Forbidden', '42501')
          const accepted: string[] = []
          let status = 'accepted'
          const waiting = requests
            .filter((r) => r.status === 'pending' && Date.parse(r.expires_at) > Date.now())
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
          for (const request of waiting) {
            if (full || seats <= 0) {
              status = 'full'
              break
            }
            decide(request, 'accepted')
            accepted.push(request.user_id)
          }
          return {
            data: {
              status,
              campaign_id: options.campaignId,
              accepted,
              remaining: requests.filter((r) => r.status === 'pending').length,
            },
          }
        }
        default:
          return undefined
      }
    },
  }
  return server
}

export type TableJoinServer = ReturnType<typeof tableJoinServer>

/**
 * The hook identity.ts calls before its own routes. Without a server on the page: nothing waits
 * (`my_join_requests` is empty) and everything else falls through. With one: the join RPCs, and
 * the table stays out of the Player's campaign list until they are let in.
 */
export function tableJoinRpc(
  page: Page,
  method: string,
  body: Record<string, unknown>,
  actor: string,
  campaigns: readonly { id: string }[],
): Answer | undefined {
  const server = servers.get(page)
  if (!server) {
    // Other specs: nobody asks to join, and the DM's table has a live code.
    if (method === 'my_join_requests' || method === 'list_campaign_join_requests')
      return { data: [] }
    if (method === 'ensure_campaign_join_code')
      return {
        data: [{ code: 'K7M2QX', expires_at: '2099-10-27T00:00:00Z', generation: 1 }],
      }
    return undefined
  }
  if (method === 'list_my_campaigns' || method === 'list_my_campaigns_with_modules') {
    if (actor !== server.playerId) return undefined
    return {
      data: campaigns
        .filter((campaign) => server.joined() || campaign.id !== server.tableId)
        .map((campaign) =>
          campaign.id === server.tableId ? { ...campaign, role: 'player' } : campaign,
        ),
    }
  }
  return server.handle(method, body, actor)
}
