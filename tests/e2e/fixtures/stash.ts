import { existsSync } from 'node:fs'
import type { Page } from '@playwright/test'

/**
 * RYT-265: the group's stash as the database answers it (contract in
 * src/shared/api/stash-functions.ts). Every table has one: empty until a spec lays something down
 * with `stashFixture(page)`. Units move between it and the satchels and purses of the identity fixture.
 */
type Row = Record<string, unknown>
type Definition = Row & { id: string }
type Stack = {
  id: string
  campaign_id: string
  character_id: string
  definition_id: string
  quantity: number
  equipped_slot: string | null
  source: string
  notes: string
  custom_name?: string | null
  image_path?: string | null
  revision: number
}
type Person = {
  id: string
  user_id: string | null
  name: string
  is_active: boolean
  absent?: boolean
  archived_at?: string | null
  character_resources: { gold: number }
}
/** What the identity fixture hands over with each call. */
export type StashWorld = {
  actor: string
  dm: boolean
  campaignId: string
  characters: Person[]
  stacks: Stack[]
  definitions: Definition[]
  events: Row[]
}
type Lot = {
  id: string
  definition_id: string
  quantity: number
  source: 'dm' | 'player' | 'shop'
  custom_name: string | null
  image_path: string | null
  notes: string
  created_at: string
}
type Move = {
  group_id: string
  kind: string
  at: string
  character_id: string | null
  by_dm: string | null | false
  lot_id: string | null
  quantity: number | null
  returned: number
  gold: number | null
  people: number | null
}
export type StashMethod =
  | 'get_stash'
  | 'list_stash_moves'
  | 'leave_in_stash'
  | 'take_from_stash'
  | 'return_to_stash'
  | 'change_stash_gold'
  | 'share_stash_gold'
  | 'remove_from_stash'
  | 'stash_all_of'
export const stashMethods: ReadonlySet<string> = new Set<StashMethod>([
  'get_stash',
  'list_stash_moves',
  'leave_in_stash',
  'take_from_stash',
  'return_to_stash',
  'change_stash_gold',
  'share_stash_gold',
  'remove_from_stash',
  'stash_all_of',
])

class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message)
}
const round = (value: number) => Math.round(value * 100) / 100

export function stashServer() {
  let lots: Lot[] = []
  let moves: Move[] = []
  let gold = 0
  let revision = 0
  let dmName: string | null = 'Olga'
  let world: StashWorld | null = null
  const classes = new Map<string, string>()
  const calls: { method: string; body: Row; actor: string }[] = []
  const requests = new Map<string, { payload: string; answer: Row }>()
  const failures = new Map<string, { times: number; message: string; lost: boolean }>()
  const delays = new Map<string, number>()

  const same = (a: Partial<Lot>, b: Partial<Lot> | Stack) =>
    a.definition_id === b.definition_id &&
    a.source === b.source &&
    (a.custom_name ?? null) === (b.custom_name ?? null) &&
    (a.image_path ?? null) === (b.image_path ?? null) &&
    (a.notes ?? '') === (b.notes ?? '')
  const addLot = (unit: Omit<Lot, 'id' | 'created_at'>, at = new Date().toISOString()) => {
    const lot = lots.find((entry) => same(entry, unit))
    if (lot) {
      if (lot.quantity === 0) lot.created_at = at
      lot.quantity += unit.quantity
      return lot
    }
    const created = { ...unit, id: crypto.randomUUID(), created_at: at }
    lots.push(created)
    return created
  }
  const loose = (w: StashWorld, characterId: string, lot: Lot) =>
    w.stacks.find((s) => s.character_id === characterId && !s.equipped_slot && same(lot, s))
  const addStack = (w: StashWorld, characterId: string, lot: Lot, quantity: number) => {
    const stack = loose(w, characterId, lot)
    if (stack) {
      stack.quantity += quantity
      stack.revision += 1
      return stack
    }
    const { definition_id, source, custom_name, image_path, notes } = lot
    const created: Stack = {
      id: crypto.randomUUID(),
      campaign_id: w.campaignId,
      character_id: characterId,
      definition_id,
      quantity,
      equipped_slot: null,
      source,
      custom_name,
      image_path,
      notes,
      revision: 0,
    }
    w.stacks.push(created)
    return created
  }
  const move = (entry: Partial<Move> & Pick<Move, 'group_id' | 'kind'>) =>
    moves.unshift({
      at: new Date().toISOString(),
      character_id: null,
      by_dm: false,
      lot_id: null,
      quantity: null,
      returned: 0,
      gold: null,
      people: null,
      ...entry,
    })
  const event = (w: StashWorld, stack: Stack, kind: string, delta: number, group: string) =>
    w.events.unshift({
      id: crypto.randomUUID(),
      character_id: stack.character_id,
      item_id: stack.id,
      actor_id: w.actor,
      kind,
      quantity_delta: delta,
      after_value: {
        quantity: stack.quantity,
        revision: stack.revision,
        definition_id: stack.definition_id,
        stash: group,
      },
      undo_of: null,
      undone_by: null,
      created_at: new Date().toISOString(),
    })

  const mine = (w: StashWorld) =>
    w.characters.find((c) => c.user_id === w.actor && !c.archived_at && c.is_active) ??
    w.characters.find((c) => c.user_id === w.actor && !c.archived_at && c.absent)
  const person = (w: StashWorld, id: unknown) => {
    const found = w.characters.find((c) => c.id === id && !c.archived_at)
    if (!found || (!w.dm && (found.user_id !== w.actor || !found.is_active)))
      return refuse('Character unavailable')
    return found
  }
  const returnable = (w: StashWorld, entry: Move) => {
    const lot = lots.find((other) => other.id === entry.lot_id)
    if (entry.kind !== 'took' || !lot || w.dm || entry.character_id !== mine(w)?.id) return 0
    return Math.min(
      (entry.quantity ?? 0) - entry.returned,
      loose(w, entry.character_id!, lot)?.quantity ?? 0,
    )
  }
  const moveJson = (w: StashWorld, entry: Move) => {
    const who = w.characters.find((c) => c.id === entry.character_id)
    const lot = lots.find((other) => other.id === entry.lot_id)
    const item = w.definitions.find((d) => d.id === lot?.definition_id)
    return {
      group_id: entry.group_id,
      kind: entry.kind,
      at: entry.at,
      who: who
        ? { character_id: who.id, name: who.name, me: !w.dm && who.id === mine(w)?.id }
        : null,
      by_dm: entry.by_dm,
      item: item
        ? {
            definition_id: item.id,
            name: item.name,
            translations: item.translations ?? null,
            icon: item.icon,
            category: item.category,
            basic_key: item.basic_key ?? null,
            image_path: lot!.image_path ?? item.image_path ?? null,
            custom_name: lot!.custom_name,
          }
        : null,
      quantity: entry.quantity,
      gold: entry.gold,
      people: entry.people,
      returnable: returnable(w, entry),
    }
  }
  const pageOf = (w: StashWorld, of: 'things' | 'gold', before: string | null, max: number) => {
    const all = moves
      .filter((entry) => (entry.lot_id !== null) === (of === 'things'))
      .filter((entry) => !before || entry.at < before)
    const groups = [...new Set(all.map((entry) => entry.group_id))]
    const kept = new Set(groups.slice(0, max))
    const rows = all.filter((entry) => kept.has(entry.group_id))
    return {
      moves: rows.map((entry) => moveJson(w, entry)),
      more: groups.length > max,
      last: rows.at(-1)?.at ?? null,
    }
  }
  const state = (w: StashWorld) => {
    const me = w.dm ? undefined : mine(w)
    const played = w.characters.filter(
      (c) => c.user_id && !c.archived_at && (c.is_active || c.absent),
    )
    const free = w.dm ? w.characters.filter((c) => !c.user_id && !c.archived_at) : []
    const things = pageOf(w, 'things', null, 20)
    const coins = pageOf(w, 'gold', null, 10)
    return {
      revision,
      gold,
      dm: w.dm,
      me: me
        ? {
            character_id: me.id,
            name: me.name,
            gold: me.character_resources.gold,
            here: !me.absent,
          }
        : null,
      people: [...played, ...free].map((c) => ({
        character_id: c.id,
        name: c.name,
        class_key: classes.get(c.id) ?? null,
        here: Boolean(c.user_id) && !c.absent,
        me: c.id === me?.id,
        ...(w.dm ? { user_id: c.user_id } : {}),
      })),
      lots: lots
        .filter((lot) => lot.quantity > 0)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(({ definition_id, ...lot }) => {
          const definition = w.definitions.find((d) => d.id === definition_id)!
          return {
            ...lot,
            definition: {
              translations: null,
              basic_key: null,
              is_template: false,
              image_path: null,
              ...definition,
              value_gp: w.dm ? (definition.value_gp ?? null) : null,
            },
          }
        }),
      moves: things.moves,
      more_moves: things.more,
      gold_moves: coins.moves,
      more_gold: coins.more,
    }
  }

  const by = (w: StashWorld) => (w.dm ? dmName : false)
  const run = (w: StashWorld, method: string, body: Row, group: string): Row => {
    const lines = (body.lines ?? []) as { item_id?: string; lot_id?: string; quantity: number }[]
    const total = lines.reduce((sum, line) => sum + line.quantity, 0)
    if (method === 'leave_in_stash') {
      const who = person(w, body.target_character)
      const units = lines.map((line) => {
        const stack = w.stacks.find((s) => s.id === line.item_id && s.character_id === who.id)
        if (!stack || stack.quantity === 0) return refuse('Item unavailable')
        if (stack.equipped_slot) return refuse('Item equipped')
        if (stack.quantity < line.quantity) return refuse('Insufficient quantity')
        return { stack, quantity: line.quantity }
      })
      for (const { stack, quantity } of units) {
        stack.quantity -= quantity
        stack.revision += 1
        const lot = addLot({
          definition_id: stack.definition_id,
          quantity,
          source: stack.source as Lot['source'],
          custom_name: stack.custom_name ?? null,
          image_path: stack.image_path ?? null,
          notes: stack.notes,
        })
        move({
          group_id: group,
          kind: 'left',
          character_id: who.id,
          by_dm: by(w),
          lot_id: lot.id,
          quantity,
        })
        event(w, stack, 'trade_out', -quantity, group)
      }
      return { quantity: total }
    }
    if (method === 'take_from_stash' || method === 'remove_from_stash') {
      if (method === 'remove_from_stash' && !w.dm) return refuse('Forbidden')
      const who = method === 'take_from_stash' ? person(w, body.target_character) : null
      const units = lines.map((line) => {
        const lot = lots.find((entry) => entry.id === line.lot_id)
        if (!lot) return refuse('Item unavailable')
        if (lot.quantity < line.quantity) return refuse('Insufficient quantity')
        return { lot, quantity: line.quantity }
      })
      for (const { lot, quantity } of units) {
        lot.quantity -= quantity
        if (who) event(w, addStack(w, who.id, lot, quantity), 'trade_in', quantity, group)
        move({
          group_id: group,
          kind: who ? 'took' : 'removed',
          character_id: who?.id ?? null,
          by_dm: by(w),
          lot_id: lot.id,
          quantity,
        })
      }
      return { quantity: total }
    }
    if (method === 'return_to_stash') {
      const who = person(w, body.target_character)
      let back = 0
      for (const entry of moves.filter((other) => other.group_id === body.target_group)) {
        const units = returnable(w, entry)
        const lot = lots.find((other) => other.id === entry.lot_id)
        if (units < 1 || !lot) continue
        const stack = loose(w, who.id, lot)!
        stack.quantity -= units
        stack.revision += 1
        entry.returned += units
        addLot({ ...lot, quantity: units })
        move({
          group_id: group,
          kind: 'returned',
          character_id: who.id,
          by_dm: by(w),
          lot_id: lot.id,
          quantity: units,
        })
        event(w, stack, 'trade_out', -units, group)
        back += units
      }
      return back > 0 ? { quantity: back } : refuse('Nothing to return')
    }
    if (method === 'change_stash_gold') {
      const amount = Number(body.amount)
      if (!w.dm && body.target_character === null) return refuse('Character unavailable')
      const who = body.target_character === null ? null : person(w, body.target_character)
      if (gold + amount < 0) return refuse('Insufficient gold')
      if (who && who.character_resources.gold - amount < 0) return refuse('Insufficient gold')
      gold = round(gold + amount)
      if (who) who.character_resources.gold = round(who.character_resources.gold - amount)
      move({
        group_id: group,
        kind: amount > 0 ? 'gold_in' : 'gold_out',
        character_id: who?.id ?? null,
        by_dm: by(w),
        gold: amount,
      })
      return { gold: Math.abs(amount) }
    }
    if (method === 'share_stash_gold') {
      if (Number(body.seen_gold) !== gold) return refuse('Stale revision')
      const ids = body.target_characters as string[]
      const people = ids.map((id) => {
        const found = w.characters.find((c) => c.id === id && c.user_id && c.is_active)
        return found ?? refuse('Character unavailable')
      })
      const each = Math.floor(gold / people.length)
      if (each < 1) return refuse('Insufficient gold')
      for (const entry of people) entry.character_resources.gold += each
      gold = round(gold - each * people.length)
      move({
        group_id: group,
        kind: 'shared',
        character_id: w.dm ? null : (mine(w)?.id ?? null),
        by_dm: by(w),
        gold: -each * people.length,
        people: people.length,
      })
      return { gold: each * people.length }
    }
    return refuse('Invalid request')
  }

  const server = {
    calls,
    sent: (method: StashMethod) => calls.filter((call) => call.method === method),
    install(page: Page) {
      servers.set(page, server)
      return server
    },
    /** Something of the campaign's storeroom on the table, by its name; the newest goes first. */
    put(
      definition: string | { id: string },
      quantity = 1,
      extra: Partial<Omit<Lot, 'id' | 'definition_id' | 'quantity'>> = {},
    ) {
      const definition_id = typeof definition === 'string' ? definition : definition.id
      // A second apart, so their order never depends on the clock.
      const at = new Date(Date.now() - 86_400_000 + (lots.length + 1) * 1000).toISOString()
      lots.push({
        id: crypto.randomUUID(),
        definition_id,
        quantity,
        source: 'dm',
        custom_name: null,
        image_path: null,
        notes: '',
        created_at: at,
        ...extra,
      })
      revision += 1
    },
    /** What the DM handed out to the stash, in one request. */
    /** RYT-273: what a delivery takes out of the stash, all or nothing. Answers a refusal. */
    handOut(
      group: string,
      lines: { character_id: string; lot_id?: string; quantity: number }[],
      coins: { character_id: string; amount: number }[],
      now: StashWorld,
    ): string | null {
      const taken = lines.filter((line) => line.lot_id)
      const wanted = new Map<string, number>()
      for (const { lot_id, quantity } of taken)
        wanted.set(lot_id!, (wanted.get(lot_id!) ?? 0) + quantity)
      for (const [id, quantity] of wanted) {
        const lot = lots.find((entry) => entry.id === id)
        if (!lot) return 'Item unavailable'
        if (lot.quantity < quantity) return 'Insufficient quantity'
      }
      const sum = round(coins.reduce((all, line) => all + line.amount, 0))
      if (sum > gold) return 'Insufficient gold'
      for (const { character_id, lot_id, quantity } of taken) {
        const lot = lots.find((entry) => entry.id === lot_id)!
        lot.quantity -= quantity
        event(now, addStack(now, character_id, lot, quantity), 'trade_in', quantity, group)
        move({
          group_id: group,
          kind: 'took',
          character_id,
          by_dm: dmName,
          lot_id: lot.id,
          quantity,
        })
      }
      for (const { character_id, amount } of coins) {
        gold = round(gold - amount)
        now.characters.find((c) => c.id === character_id)!.character_resources.gold += amount
        move({ group_id: group, kind: 'gold_out', character_id, by_dm: dmName, gold: -amount })
      }
      if (taken.length || coins.length) revision += 1
      return null
    },
    loot(group: string, lines: { definition_id: string; quantity: number }[], coins: number) {
      if (lines.length === 0 && coins <= 0) return
      for (const { definition_id, quantity } of lines) {
        const lot = addLot({
          definition_id,
          quantity,
          source: 'dm',
          custom_name: null,
          image_path: null,
          notes: '',
        })
        move({ group_id: group, kind: 'loot', by_dm: dmName, lot_id: lot.id, quantity })
      }
      if (coins > 0) {
        gold = round(gold + coins)
        move({ group_id: group, kind: 'gold_loot', by_dm: dmName, gold: coins })
      }
      revision += 1
    },
    setGold(amount: number) {
      gold = amount
      revision += 1
    },
    gold: () => gold,
    /** The last call's, to act as whoever made it. */
    world: () => world,
    units: () => lots.reduce((sum, lot) => sum + lot.quantity, 0),
    setDmName(name: string | null) {
      dmName = name
    },
    setClass: (characterId: string, key: string) => void classes.set(characterId, key),
    /** A movement of before, for the lists. */
    past(entry: Partial<Move> & { kind: string; definition_id?: string }, minutesAgo = 60) {
      const lot = lots.find((other) => other.definition_id === entry.definition_id)
      const { definition_id: _definition, ...rest } = entry
      move({
        group_id: crypto.randomUUID(),
        at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
        lot_id: lot?.id ?? null,
        ...rest,
      })
      moves = moves.sort((a, b) => b.at.localeCompare(a.at))
    },
    /** Another person, on their own phone. */
    as(actor: string, method: StashMethod, body: Row) {
      if (!world) throw new Error('Nobody has read the stash yet')
      const group = crypto.randomUUID()
      run({ ...world, actor, dm: false }, method, body, group)
      revision += 1
      return group
    },
    lotOf: (definitionId: string) => lots.find((lot) => lot.definition_id === definitionId)!,
    delay: (method: StashMethod, ms: number) => void delays.set(method, ms),
    delayFor: (method: string) => delays.get(method) ?? 0,
    /** The next calls fail; with `lost` they were done and only the answer did not come. */
    fail: (
      method: StashMethod,
      { times = 1, message = 'Service unavailable', lost = false } = {},
    ) => void failures.set(method, { times, message, lost }),
    signal: (campaignId: string) => ({
      campaign_id: campaignId,
      revision,
      updated_at: new Date().toISOString(),
    }),
    handle(method: string, body: Row, now: StashWorld): { data: unknown; status?: number } {
      world = now
      calls.push({ method, body, actor: now.actor })
      const failure = failures.get(method)
      const fails = failure && failure.times > 0
      if (fails) failure.times -= 1
      if (fails && !failure.lost) return { data: { message: failure.message }, status: 503 }
      if (method === 'get_stash') return { data: state(now) }
      if (method === 'list_stash_moves') {
        const page = pageOf(
          now,
          body.of as 'things' | 'gold',
          (body.before_at as string | null) ?? null,
          Number(body.max_rows ?? 20),
        )
        return { data: { moves: page.moves, next_before: page.more ? page.last : null } }
      }
      const id = String(body.request_id)
      const payload = JSON.stringify([method, now.actor, body])
      const prior = requests.get(id)
      try {
        if (prior && prior.payload !== payload) return refuse('Request mismatch')
        if (!prior) {
          requests.set(id, { payload, answer: { group_id: id, ...run(now, method, body, id) } })
          revision += 1
        }
      } catch (error) {
        if (error instanceof Refusal)
          return { data: { message: error.message, code: 'P0001' }, status: 400 }
        throw error
      }
      if (fails) return { data: { message: failure.message }, status: 503 }
      return { data: { ...requests.get(id)!.answer, stash: state(now) } }
    },
  }
  return server
}
export type StashServer = ReturnType<typeof stashServer>
const servers = new WeakMap<Page, StashServer>()

/** The stash of this page's table, to lay things on it. */
export const stashFixture = (page: Page) => servers.get(page) ?? stashServer().install(page)

/** The hook identity.ts calls for the functions of the stash. */
export async function stashRpc(
  page: Page,
  method: string,
  body: Row,
  world: StashWorld,
  respond: (data: unknown, status?: number) => Promise<void>,
) {
  const server = stashFixture(page)
  const wait = server.delayFor(method)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  const reply = server.handle(method, body, world)
  return respond(reply.data, reply.status)
}

/** The paintings of the application from this repository, so a capture never waits for the network. */
export async function localPaintings(page: Page) {
  await page.route('https://media.rytta.app/paintings/**', (route) => {
    const path = `art/paintings/${new URL(route.request().url()).pathname.split('/paintings/')[1]}`
    return existsSync(path)
      ? route.fulfill({ path, contentType: 'image/webp' })
      : route.fulfill({ status: 404 })
  })
}
