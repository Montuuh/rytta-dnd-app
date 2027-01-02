import type { Page } from '@playwright/test'
import { emptyEconomySnapshot } from './identity.ts'
import { createMarket, type MarketOptions } from './market.ts'

// RYT-208 SDK contract fixture: an in-memory economy snapshot mirroring get_economy_snapshot and
// the three write RPCs. TEST DATA, never live data: the campaign below is invented to raise one
// finding of each class. Authorization and the server's own numbers are verified in
// tests/database/economy.test.ts; the rules in src/features/economy/domain.
type Json = Record<string, unknown>
type Ack = {
  id: string
  rule: string
  subject: string
  fingerprint: string
  rules_version: number
  note: string | null
  created_at: string
}

const id = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const arinId = id('c', 1)
export const beraId = id('c', 2)
export const tomasId = id('c', 3)
export const lioId = id('c', 4)
export const potionId = id('d', 1)
export const swordId = id('d', 2)
export const stoneId = id('d', 3)
export const forgeShopId = id('a', 1)

const base = {
  ...emptyEconomySnapshot,
  campaign: { party_level: 5, level_since: '2026-11-20T18:00:00Z', suggested_level: 5 },
  characters: [
    { id: arinId, name: 'Arin', status: 'active', level: 5, gold: 3000 },
    { id: beraId, name: 'Bera', status: 'active', level: 5, gold: 610 },
    { id: tomasId, name: 'Tomás', status: 'active', level: 5, gold: 240 },
    { id: lioId, name: 'Lio', status: 'absent', level: 5, gold: 930 },
  ],
  definitions: [
    {
      id: potionId,
      revision: 2,
      name: 'Poción de curación',
      translations: null,
      category: 'consumable',
      rarity: 'common',
      value_gp: 50,
      basic_key: null,
      origin: 'dm',
      is_template: false,
      archived: false,
      properties: {},
      pack: null,
    },
    {
      id: swordId,
      revision: 1,
      name: 'Espada larga +2',
      translations: null,
      category: 'weapon',
      rarity: 'uncommon',
      value_gp: 400,
      basic_key: null,
      origin: 'dm',
      is_template: false,
      archived: false,
      properties: { attackBonus: 2, damageBonus: 2, dice: '1d8', damageType: 'slashing' },
      pack: null,
    },
    {
      id: stoneId,
      revision: 1,
      name: 'Piedra de luna',
      translations: null,
      category: 'treasure',
      rarity: 'common',
      value_gp: null,
      basic_key: null,
      origin: 'dm',
      is_template: false,
      archived: false,
      properties: {},
      pack: null,
    },
  ],
  holdings: [
    { character_id: lioId, definition_id: swordId, source: 'dm', quantity: 1 },
    { character_id: beraId, definition_id: stoneId, source: 'dm', quantity: 1 },
  ],
  shops: [
    {
      id: forgeShopId,
      revision: 3,
      name: 'El Yunque',
      kind: null,
      visibility: 'party',
      mode: 'auto',
      resale_percent: 60,
      is_open: true,
      access: [],
      modifiers: [{ character_id: beraId, percent: -50 }],
    },
  ],
  listings: [
    {
      id: id('b', 1),
      revision: 1,
      shop_id: forgeShopId,
      definition_id: potionId,
      price: 50,
      stock: null,
      visibility: 'shop',
      access: [],
    },
  ],
}

const sampleCharter = { ...base.charter, magic_factor: 0.5, price_index: 1.2, revision: 2 }

export function economyServer(
  options: {
    empty?: boolean
    failing?: boolean
    stale?: boolean
    /** The other screen changed the tolerance and the rewards, not what the DM edits. */
    staleOther?: boolean
    partial?: string[]
    /** The money machine was accepted earlier, at inputs that have since moved. */
    changedAck?: boolean
    /** Accepted earlier, and no rule raises it any more. */
    orphan?: boolean
    /** Awaited before each revoke is answered; false refuses it. */
    onRevoke?: () => Promise<boolean | void>
    /** RYT-210: Arin's purse is low, so the party sits below the curve and the reward has coin. */
    below?: boolean
    /** RYT-210: the server's count of reward moments since the level-up. */
    moments?: number
    /** RYT-211: extra snapshot fields read live at every request (purses, river, promises, journal). */
    extra?: () => Json
    /** RYT-212: the living market: a second shop, weapons to reprice and the three market functions. */
    market?: MarketOptions
    /** RYT-209: another campaign's rows (shops, listings, definitions, characters, holdings, level) in place of the sample. */
    world?: Partial<
      Pick<
        typeof base,
        'shops' | 'listings' | 'definitions' | 'characters' | 'holdings' | 'campaign'
      >
    >
    /** RYT-209: called with the rows after every applied fix, to mirror them into another fixture's reads. */
    onFix?: (rows: typeof base) => void
  } = {},
) {
  const calls: { method: string; body: Json }[] = []
  let charter = options.empty ? base.charter : sampleCharter
  let acknowledgements: Ack[] = options.changedAck
    ? [
        {
          id: id('e', 1),
          rule: 'M1',
          subject: `shop:${forgeShopId}|listing:${id('b', 1)}`,
          fingerprint: 'p1|m1|r1|modeauto',
          rules_version: 1,
          note: 'Bera es mercader',
          created_at: '2026-11-28T10:00:00Z',
        },
      ]
    : []
  if (options.orphan)
    acknowledgements.push({
      id: id('e', 2),
      rule: 'M1',
      subject: `shop:${forgeShopId}|listing:${id('b', 99)}`,
      fingerprint: 'gone',
      rules_version: 1,
      note: 'Ya no se vende',
      created_at: '2026-11-28T10:00:00Z',
    })
  let stale = options.stale ?? options.staleOther ?? false
  let failing = options.failing ?? false
  // RYT-209: the rows a fix changes live here, so the next read shows them (revisions move by one).
  const world = structuredClone({ ...base, ...options.world })
  const market = options.market ? createMarket(world as never, options.market) : null
  const fixCalls: { actions: Json[]; requestId: string }[] = []
  const merges: Json[] = []
  const snapshot = () =>
    options.empty
      ? { ...emptyEconomySnapshot, charter, acknowledgements }
      : {
          ...base,
          ...world,
          characters: options.below
            ? world.characters.map((c) => (c.id === arinId ? { ...c, gold: 900 } : c))
            : world.characters,
          charter,
          acknowledgements,
          partial: options.partial ?? [],
          ...(market ? market.fields() : {}),
          ...(options.moments === undefined ? {} : { reward_moments_since_level: options.moments }),
          ...(options.extra?.() ?? {}),
        }
  type Row = { id: string; revision: number } & Json
  const rowOf = (action: Json): { rows: Row[]; id: unknown } => {
    if (action.kind === 'listing') return { rows: world.listings as Row[], id: action.listing_id }
    if (action.kind === 'shop') return { rows: world.shops as unknown as Row[], id: action.shop_id }
    return { rows: world.definitions as unknown as Row[], id: action.definition_id }
  }
  /** As apply_economy_fix: every revision is checked first, then only the named columns change. */
  function applyFix(actions: Json[]) {
    for (const action of actions) {
      if (action.kind === 'modifier') {
        const shop = world.shops.find((s) => s.id === action.shop_id)
        const current =
          shop?.modifiers.find((m) => m.character_id === action.character_id)?.percent ?? 0
        if (current !== action.expected_percent) return null
      } else {
        const { rows, id: target } = rowOf(action)
        if (rows.find((row) => row.id === target)?.revision !== action.revision) return null
      }
    }
    const applied: Json[] = []
    const undo: Json[] = []
    for (const action of actions) {
      if (action.kind === 'modifier') {
        const shop = world.shops.find((s) => s.id === action.shop_id)!
        const before =
          shop.modifiers.find((m) => m.character_id === action.character_id)?.percent ?? 0
        shop.modifiers = shop.modifiers.filter((m) => m.character_id !== action.character_id)
        if (action.percent !== 0)
          shop.modifiers.push({
            character_id: String(action.character_id),
            percent: Number(action.percent),
          })
        applied.push({
          kind: 'modifier',
          id: action.shop_id,
          character_id: action.character_id,
          before: { percent: before },
          after: { percent: action.percent },
        })
        undo.push({
          kind: 'modifier',
          shop_id: action.shop_id,
          character_id: action.character_id,
          expected_percent: action.percent,
          percent: before,
        })
        continue
      }
      const { rows, id: target } = rowOf(action)
      const row = rows.find((r) => r.id === target)!
      const keys = Object.keys(action).filter(
        (key) => !['kind', 'revision', 'listing_id', 'shop_id', 'definition_id'].includes(key),
      )
      const before: Json = { revision: row.revision }
      const after: Json = {}
      for (const key of keys) {
        before[key] = row[key]
        row[key] = action[key]
        after[key] = action[key]
      }
      row.revision += 1
      after.revision = row.revision
      const idKey =
        action.kind === 'listing'
          ? 'listing_id'
          : action.kind === 'shop'
            ? 'shop_id'
            : 'definition_id'
      applied.push({ kind: action.kind, id: target, before, after })
      const { revision: _drop, ...restore } = before
      void _drop
      undo.push({ kind: action.kind, [idKey]: target, revision: row.revision, ...restore })
    }
    options.onFix?.(world as never)
    return { applied, undo }
  }
  return {
    calls,
    market,
    fixCalls,
    merges,
    /** Another DM changed a row meanwhile: its revision moves, so a fix built on the old one is stale. */
    touch(kind: 'listing' | 'shop' | 'item', rowId: string) {
      const rows = (
        kind === 'listing' ? world.listings : kind === 'shop' ? world.shops : world.definitions
      ) as Row[]
      rows.find((row) => row.id === rowId)!.revision += 1
    },
    rows: () => world,
    acknowledgements: () => acknowledgements,
    charter: () => charter,
    recover: () => {
      failing = false
    },
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_economy_snapshot|save_economy_charter|acknowledge_finding|revoke_acknowledgement|apply_economy_fix|merge_item_definitions|start_market_event|end_market_event|get_shop_market_notes)$/,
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
          if (failing) return respond({ message: 'boom' }, 500)
          const marketAnswer = market?.handle(method, body)
          if (marketAnswer) return respond(marketAnswer.data, marketAnswer.status)
          if (method === 'get_economy_snapshot') return respond(snapshot())
          if (method === 'apply_economy_fix') {
            const actions = body.actions as Json[]
            fixCalls.push({ actions, requestId: String(body.request_id) })
            const result = applyFix(actions)
            return result ? respond(result) : respond({ message: 'Stale revision' }, 400)
          }
          if (method === 'merge_item_definitions') {
            merges.push(body)
            world.definitions = world.definitions.filter((d) => d.id !== body.source_definition)
            for (const listing of world.listings)
              if (listing.definition_id === body.source_definition)
                listing.definition_id = String(body.target_definition)
            return respond({ source: body.source_definition, target: body.target_definition })
          }
          if (method === 'save_economy_charter') {
            if (stale) {
              stale = false
              // Another DM saved first: the charter the next read returns is theirs.
              charter = options.staleOther
                ? {
                    ...charter,
                    tolerance: 'strict',
                    rewards_per_level: 9,
                    revision: charter.revision + 1,
                  }
                : { ...charter, wealth_factor: 2, revision: charter.revision + 1 }
              return respond({ message: 'Stale revision' }, 400)
            }
            charter = { ...(body.payload as typeof charter), revision: charter.revision + 1 }
            return respond(charter)
          }
          if (method === 'acknowledge_finding') {
            const payload = body.payload as Omit<Ack, 'id' | 'created_at'>
            const saved: Ack = {
              id: String(body.target_acknowledgement),
              ...payload,
              note: payload.note || null,
              created_at: '2026-12-03T10:00:00Z',
            }
            acknowledgements = [
              ...acknowledgements.filter(
                (ack) => !(ack.rule === saved.rule && ack.subject === saved.subject),
              ),
              saved,
            ]
            return respond(saved)
          }
          if ((await options.onRevoke?.()) === false) return respond({ message: 'boom' }, 500)
          acknowledgements = acknowledgements.filter(
            (ack) => ack.id !== body.target_acknowledgement,
          )
          return respond({ id: body.target_acknowledgement, revoked: true })
        },
      )
    },
  }
}
