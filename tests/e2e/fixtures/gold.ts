import { playerId } from './identity.ts'
import { stashFixture } from './stash.ts'
import type { Page } from '@playwright/test'
import { arinId, beraId, economyServer, lioId, tomasId } from './economy.ts'

// RYT-211 SDK contract fixture: an in-memory gold journal mirroring award_gold, charge_gold,
// undo_gold, list_gold_movements and the promise RPCs, on top of the economy snapshot. TEST DATA,
// never live data. The server's own rules (even split, negative purse, undo once, promise paid and
// reopened) are verified in tests/database/gold-journal.test.ts; here the contract is the shape.
type Json = Record<string, unknown>
type Purse = { id: string; name: string; status: 'active' | 'absent'; level: number; gold: number }
type Row = {
  id: string
  character_id: string
  character_name: string
  delta: number
  balance_after: number
  kind: string
  reason: string | null
  group_id: string | null
  reverses_group: string | null
  quest_id: string | null
  encounter_id: string | null
  promise_id: string | null
  order_id: null
  trade_id: null
  reconstructed: boolean
  created_at: string
}
export type Promise_ = {
  id: string
  quest_id: string | null
  quest_title: string | null
  quest_status: string | null
  encounter_id: string | null
  gold: number | null
  items_note: string
  promised_by: string
  status: 'open' | 'paid' | 'void'
  paid_group: string | null
  revision: number
  created_at: string
  updated_at: string
  settled_at: string | null
}

const cents = (value: number) => Math.round(value * 100)
let counter = 0
const uuid = () => {
  counter += 1
  return `d0000000-0000-4000-8000-${String(counter).padStart(12, '0')}`
}

export function goldServer(
  options: {
    /** The quests the promises hang from (title and status), read live. */
    quests?: () => { id: string; title: string; status: string }[]
    failing?: boolean
    /** Starts with these promises. */
    promises?: Partial<Promise_>[]
    /** A rebuilt row of the history, which the journal shows and cannot undo. */
    rebuilt?: boolean
    /** This many older sales in the journal, to page through. */
    history?: number
    /** Hand adjustments of the current level per character, as the snapshot's journal counts them. */
    manual?: {
      character_id: string
      count: number
      unreasoned_count: number
      unreasoned_net: number
    }[]
    /** Arin's purse is low (900), so the party sits below the curve and a reward has coin. */
    below?: boolean
  } = {},
) {
  const calls: { method: string; body: Json }[] = []
  let purses: Purse[] = [
    { id: arinId, name: 'Arin', status: 'active', level: 5, gold: options.below ? 900 : 3000 },
    { id: beraId, name: 'Bera', status: 'active', level: 5, gold: 610 },
    { id: tomasId, name: 'Tomás', status: 'active', level: 5, gold: 240 },
    { id: lioId, name: 'Lio', status: 'absent', level: 5, gold: 930 },
  ]
  let rows: Row[] = options.rebuilt
    ? [
        {
          id: uuid(),
          character_id: beraId,
          character_name: 'Bera',
          delta: 120,
          balance_after: 610,
          kind: 'manual',
          reason: null,
          group_id: null,
          reverses_group: null,
          quest_id: null,
          encounter_id: null,
          promise_id: null,
          order_id: null,
          trade_id: null,
          reconstructed: true,
          created_at: '2026-11-25T18:00:00Z',
        },
      ]
    : []
  rows = [
    ...rows,
    ...Array.from({ length: options.history ?? 0 }, (_, index): Row => ({
      id: uuid(),
      character_id: beraId,
      character_name: 'Bera',
      delta: 10,
      // Newest first: the purse was 10 gp lower before each sale, back to the first.
      balance_after: 610 - 10 * index,
      kind: 'sale',
      reason: `Venta ${index + 1}`,
      group_id: null,
      reverses_group: null,
      quest_id: null,
      encounter_id: null,
      promise_id: null,
      order_id: null,
      trade_id: null,
      reconstructed: false,
      created_at: new Date(Date.parse('2026-11-30T10:00:00Z') - index * 60_000).toISOString(),
    })),
  ]
  let promises: Promise_[] = (options.promises ?? []).map((promise) => ({
    id: uuid(),
    quest_id: null,
    quest_title: null,
    quest_status: null,
    encounter_id: null,
    gold: null,
    items_note: '',
    promised_by: '',
    status: 'open',
    paid_group: null,
    revision: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    settled_at: null,
    ...promise,
  }))
  const replies = new Map<string, unknown>()
  let clock = Date.parse('2026-12-03T10:00:00Z')
  const tick = () => new Date((clock += 60_000)).toISOString()

  const withQuest = (promise: Promise_): Promise_ => {
    const quest = promise.quest_id
      ? options.quests?.().find((entry) => entry.id === promise.quest_id)
      : undefined
    return {
      ...promise,
      quest_title: quest?.title ?? promise.quest_title,
      quest_status: quest?.status ?? promise.quest_status,
    }
  }
  const named = (id: string) => purses.find((purse) => purse.id === id)!

  const economy = economyServer({
    extra: () => ({
      characters: purses,
      promises: promises.map((promise) => {
        const p = withQuest(promise)
        return {
          id: p.id,
          quest_id: p.quest_id,
          quest_status: p.quest_status,
          gold: p.gold,
          status: p.status,
          created_at: p.created_at,
        }
      }),
      journal: { reconstructed_until: null, manual: options.manual ?? [] },
      river: [
        {
          level: 4,
          from: '2026-10-02T18:00:00Z',
          to: '2026-11-20T18:00:00Z',
          sources: { award: 900, loot: 150, sale: 75.5, manual_in: 0 },
          sinks: { purchase: 420, charge: 60, manual_out: 0 },
          transfers: 40,
        },
        {
          level: 5,
          from: '2026-11-20T18:00:00Z',
          to: null,
          sources: {
            award: rows
              .filter((row) => row.kind === 'award')
              .reduce((sum, row) => sum + row.delta, 0),
            loot: 0,
            sale: 0,
            manual_in: 0,
          },
          sinks: {
            purchase: 130,
            charge: -rows
              .filter((row) => row.kind === 'charge')
              .reduce((sum, row) => sum + row.delta, 0),
            manual_out: 0,
          },
          transfers: 0,
        },
      ],
    }),
  })

  /** Moves gold for each line as the server does: all or nothing, one row per character. */
  const move = (
    kind: 'award' | 'charge' | 'loot' | 'undo',
    lines: { character_id: string; amount: number }[],
    group: string,
    meta: Partial<Row>,
  ) => {
    // A charge takes `amount`; an undo adds its (signed) amount: neither may leave a purse below zero.
    if (
      kind !== 'award' &&
      kind !== 'loot' &&
      lines.some(
        (line) =>
          named(line.character_id).gold + (kind === 'undo' ? line.amount : -line.amount) < 0,
      )
    )
      return null
    const made = lines.map((line) => {
      const purse = named(line.character_id)
      const delta = kind === 'charge' ? -line.amount : line.amount
      purse.gold = Math.round((purse.gold + delta) * 100) / 100
      const row: Row = {
        id: uuid(),
        character_id: purse.id,
        character_name: purse.name,
        delta,
        balance_after: purse.gold,
        kind,
        reason: null,
        group_id: group,
        reverses_group: null,
        quest_id: null,
        encounter_id: null,
        promise_id: null,
        order_id: null,
        trade_id: null,
        reconstructed: false,
        created_at: tick(),
        ...meta,
      }
      rows = [row, ...rows]
      return row
    })
    return made
  }

  const fail = (message: string, status = 400) => ({ status, body: { message, code: 'P0001' } })

  return {
    calls,
    purses: () => purses,
    rows: () => rows,
    promises: () => promises.map(withQuest),
    /** Players-side proof: nothing here is reachable but through the DM-only RPCs. */
    async install(page: Page) {
      await economy.install(page)
      // RYT-273: who the cart can give to, and what they have.
      await page.route('**/rest/v1/characters?*', (route) => {
        const query = new URL(route.request().url()).searchParams
        if (!query.get('or')?.includes('absent')) return route.fallback()
        return route.fulfill({
          json: purses.map(({ id, name }) => ({
            id,
            name,
            user_id: playerId,
            is_active: name !== 'Lio',
            absent: name === 'Lio',
            archived_at: null,
          })),
        })
      })
      await page.route('**/rest/v1/character_resources?*', (route) =>
        route.fulfill({ json: purses.map(({ id, gold }) => ({ character_id: id, gold })) }),
      )
      await page.route(
        /\/rest\/v1\/rpc\/(distribute_loot|award_gold|charge_gold|undo_gold|list_gold_movements|list_reward_promises|save_reward_promise|set_reward_promise_status)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          let body: Json = {}
          try {
            body = route.request().postDataJSON() ?? {}
          } catch {
            /* GET */
          }
          calls.push({ method, body })
          const respond = (data: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
          const refuse = (message: string) => {
            const { status, body: error } = fail(message)
            return respond(error, status)
          }
          // RYT-273: gold alone is this journal's; things too, and the stash, are the other fixtures'.
          if (method === 'distribute_loot' && (body.allocations as unknown[]).length > 0)
            return route.fallback()
          if (options.failing) return respond({ message: 'boom' }, 500)
          const request = String(body.request_id ?? '')
          if (request && replies.has(request)) return respond(replies.get(request))
          const answer = (data: unknown) => {
            if (request) replies.set(request, data)
            return respond(data)
          }

          if (method === 'list_gold_movements') {
            const character = body.target_character as string | null
            const visible = rows
              .filter((row) => !character || row.character_id === character)
              .sort((a, b) =>
                a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0,
              )
            const undone = new Set(rows.map((row) => row.reverses_group).filter(Boolean))
            const before = body.before_at as string | null
            const page = visible
              .filter((row) => !before || row.created_at < before)
              .slice(0, Number(body.max_rows ?? 50))
            const last = page.at(-1)
            const more = last && visible.some((row) => row.created_at < last.created_at)
            return respond({
              movements: page.map((row) => ({
                ...row,
                undone: row.group_id !== null && undone.has(row.group_id),
              })),
              next_before: more ? last.created_at : null,
            })
          }
          if (method === 'list_reward_promises') {
            const quest = body.target_quest as string | null
            return respond(
              promises
                .filter((promise) => !quest || promise.quest_id === quest)
                .map(withQuest)
                .sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')),
            )
          }
          if (method === 'save_reward_promise') {
            const payload = body.payload as Json
            const id = String(body.target_promise)
            const current = promises.find((promise) => promise.id === id)
            if (Number(body.expected_revision) === 0) {
              const made: Promise_ = {
                id,
                quest_id: (payload.quest_id as string) ?? null,
                quest_title: null,
                quest_status: null,
                encounter_id: (payload.encounter_id as string) ?? null,
                gold: (payload.gold as number | null) ?? null,
                items_note: String(payload.items_note ?? ''),
                promised_by: String(payload.promised_by ?? ''),
                status: 'open',
                paid_group: null,
                revision: 1,
                created_at: tick(),
                updated_at: tick(),
                settled_at: null,
              }
              promises = [made, ...promises]
              return answer(withQuest(made))
            }
            if (!current || current.revision !== Number(body.expected_revision))
              return refuse('Stale revision')
            Object.assign(current, {
              quest_id: (payload.quest_id as string) ?? null,
              gold: (payload.gold as number | null) ?? null,
              items_note: String(payload.items_note ?? ''),
              promised_by: String(payload.promised_by ?? ''),
              revision: current.revision + 1,
            })
            return answer(withQuest(current))
          }
          if (method === 'set_reward_promise_status') {
            const current = promises.find((promise) => promise.id === body.target_promise)
            if (!current || current.revision !== Number(body.expected_revision))
              return refuse('Stale revision')
            current.status = body.new_status as Promise_['status']
            current.revision += 1
            current.settled_at = current.status === 'open' ? null : tick()
            return answer(withQuest(current))
          }

          if (method === 'undo_gold') {
            const group = String(body.target_group)
            const original = rows.filter((row) => row.group_id === group)
            if (original.length === 0) return refuse('Invalid request')
            if (rows.some((row) => row.reverses_group === group)) return refuse('Already undone')
            if (
              original.some(
                (row) => row.reconstructed || !['award', 'charge', 'loot'].includes(row.kind),
              )
            )
              return refuse('Invalid state')
            const made = move(
              'undo',
              original.map((row) => ({ character_id: row.character_id, amount: -row.delta })),
              request,
              { reverses_group: group, reason: original[0]!.reason },
            )
            if (!made) return refuse('Insufficient gold')
            const reopened = promises.find((promise) => promise.paid_group === group)
            if (reopened) {
              Object.assign(reopened, {
                status: 'open',
                paid_group: null,
                settled_at: null,
                revision: reopened.revision + 1,
              })
            }
            return answer({
              group_id: request,
              kind: 'undo',
              reverses_group: group,
              movements: made.map(({ id, character_id, delta, balance_after }) => ({
                id,
                character_id,
                delta,
                balance_after,
              })),
              promise: reopened ? withQuest(reopened) : null,
            })
          }

          if (method === 'distribute_loot') {
            const gold = body.gold as Json
            const promise = promises.find((entry) => entry.id === gold.promise_id)
            if (promise && promise.status !== 'open') return refuse('Invalid state')
            const made = move(
              gold.award ? 'award' : 'loot',
              (gold.lines ?? []) as { character_id: string; amount: number }[],
              request,
              {
                reason: (gold.reason as string) ?? null,
                quest_id: (gold.quest_id as string) ?? promise?.quest_id ?? null,
                encounter_id: (gold.encounter_id as string) ?? null,
                promise_id: promise?.id ?? null,
              },
            )!
            if (gold.stash) stashFixture(page).loot(request, [], Number(gold.stash))
            if (promise)
              Object.assign(promise, {
                status: 'paid',
                paid_group: request,
                settled_at: tick(),
                revision: promise.revision + 1,
              })
            return answer({
              allocations: [],
              batch_id: null,
              gold: {
                group_id: request,
                reason: gold.reason ?? null,
                movements: made,
                ...(gold.stash ? { stash: gold.stash } : {}),
                ...(promise ? { promise: withQuest(promise) } : {}),
              },
            })
          }
          // award_gold and charge_gold
          const payload = body.payload as Json
          const award = method === 'award_gold'
          const reason = String(payload.reason ?? '').trim()
          if (!reason) return refuse('Invalid request')
          let lines: { character_id: string; amount: number }[]
          if (payload.split === 'even') {
            const ids = (payload.characters as string[])
              .map((id) => named(id))
              .sort((a, b) => a.name.localeCompare(b.name))
            const total = cents(Number(payload.total))
            const share = Math.floor(total / ids.length)
            const rest = total - share * ids.length
            lines = ids.map((purse, index) => ({
              character_id: purse.id,
              amount: (share + (index < rest ? 1 : 0)) / 100,
            }))
          } else {
            lines = payload.lines as { character_id: string; amount: number }[]
          }
          const promise = payload.promise_id
            ? promises.find((entry) => entry.id === payload.promise_id)
            : undefined
          if (promise && promise.status !== 'open') return refuse('Invalid state')
          const made = move(award ? 'award' : 'charge', lines, request, {
            reason,
            quest_id: (payload.quest_id as string) ?? promise?.quest_id ?? null,
            encounter_id: (payload.encounter_id as string) ?? null,
            promise_id: promise?.id ?? null,
          })
          if (!made) return refuse('Insufficient gold')
          if (promise) {
            Object.assign(promise, {
              status: 'paid',
              paid_group: request,
              settled_at: tick(),
              revision: promise.revision + 1,
            })
          }
          return answer({
            group_id: request,
            kind: award ? 'award' : 'charge',
            reason,
            movements: made
              .map(({ id, character_id, delta, balance_after }) => ({
                id,
                character_id,
                delta,
                balance_after,
              }))
              .reverse(),
            promise: promise ? withQuest(promise) : null,
          })
        },
      )
    },
  }
}
