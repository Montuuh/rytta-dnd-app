import { readFileSync } from 'node:fs'

// RYT-247: preview_starting_kit, claim_starting_kit and undo_starting_kit as the SQL answers them
// (20270214120000_starting_kits.sql), over the identity fixture's sheets, characters and
// inventory. Kits come from the SRD test copy; an item is in the campaign when the storeroom holds
// it unarchived or the SRD item pack offers it. TEST DATA, never a real campaign.

type Line =
  | { id: string; ref: string; qty: number; equip?: string }
  | { id: string; choose: string[]; default: string; qty: number }
type Start = { options: { id: string; gold: number; items: Line[] }[] }
type Entry = { key: string; name_en: string; name_es: string; data: { index: { start?: Start } } }
type BasicItem = {
  key: string
  source: string
  name: { en: string; es: string }
  category: string
  icon: string
  slot_kind: string
  rarity?: string
  weightLb: number
  costCp: number
  properties: Record<string, unknown>
}

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown
const classes = (json('tests/fixtures/srd/classes.json') as { classes: Entry[] }).classes
const backgrounds = (json('tests/fixtures/srd/origins.json') as { backgrounds: Entry[] })
  .backgrounds
const basicItems = (json('tests/fixtures/srd/items/basic-items.json') as { items: BasicItem[] })
  .items

/** Test switches: references the campaign cannot give, classes or backgrounds without a kit and
 * claims that fail as if the network dropped. Reset after each test that sets them. */
export const startingKitState = {
  missing: [] as string[],
  noKit: [] as string[],
  failClaims: 0,
  /** Purses the fixture answers `character_resources` reads for, set to this gold first: the
   * identity fixture leaves that read unanswered (the purse stays unknown). */
  purses: {} as Record<string, number>,
  /** What the character spent of its kit before the DM undoes it: gold and storeroom refs. */
  spent: null as { gold: number; refs: string[] } | null,
  /** The server's refusal for the next claim (for example 'Starting kit limit'). */
  refuseClaim: null as string | null,
}
export function resetStartingKits() {
  startingKitState.missing = []
  startingKitState.noKit = []
  startingKitState.failClaims = 0
  startingKitState.purses = {}
  startingKitState.spent = null
  startingKitState.refuseClaim = null
}

type Definition = Record<string, unknown> & { id: string; revision: number }
type Stack = {
  id: string
  campaign_id: string
  character_id: string
  definition_id: string
  quantity: number
  equipped_slot: string | null
  source: string
  notes: string
  revision: number
}
type Event = {
  id: string
  character_id: string
  item_id: string
  actor_id: string
  kind: string
  quantity_delta: number
  after_value: Record<string, unknown>
  undo_of: string | null
  undone_by: string | null
  created_at: string
  kit_id?: string
}
export type StartingKitDeps = {
  actor: string
  dm: boolean
  campaignId: string
  sheets: Map<string, { status: string; build: Record<string, unknown>; armor_class: number }>
  characters: {
    id: string
    name: string
    user_id: string | null
    character_resources: { gold: number; revision: number }
  }[]
  inventory: { stacks: Stack[]; definitions: Definition[]; events: Event[] }
  /** The request's query string (PostgREST filters of a table read). */
  query?: URLSearchParams
}

type Kit = {
  id: string
  granted_at: string
  character_id: string
  owner_id: string | null
  status: 'granted' | 'undone'
  items: { definition_id: string; qty: number; item_id: string }[]
  gold: number
}
type Memory = {
  kits: Kit[]
  requests: Map<string, { actor: string; payload: string; result: unknown }>
  movements: Record<string, unknown>[]
  counter: number
  purses: Set<string>
  /** Characters whose sheet was already finished when the page opened (the seeded ones). */
  seasoned: Set<string> | null
  /** What a refused claim told: the server's status says the same from then on. */
  blocked: Map<string, string>
}
// One memory per fixture page (keyed by its inventory state).
const memories = new WeakMap<object, Memory>()
const memoryOf = (key: object) => {
  let memory = memories.get(key)
  if (!memory) {
    memory = {
      kits: [],
      requests: new Map(),
      movements: [],
      counter: 0,
      purses: new Set(),
      seasoned: null,
      blocked: new Map(),
    }
    memories.set(key, memory)
  }
  return memory
}

const entryStart = (list: Entry[], key: unknown) => {
  if (typeof key !== 'string' || startingKitState.noKit.includes(key)) return null
  const found = list.find((entry) => entry.key === key)
  return found?.data.index.start ? { entry: found, start: found.data.index.start } : null
}

type Reply = { status: number; body: unknown }
const ok = (body: unknown): Reply => ({ status: 200, body })
const refuse = (message: string, code = 'P0001', status = 400): Reply => ({
  status,
  body: { code, message },
})

export function startingKitRpc(
  method: string,
  body: Record<string, unknown>,
  deps: StartingKitDeps,
): Reply | undefined {
  const memory = memoryOf(deps.inventory)
  for (const [id, gold] of Object.entries(startingKitState.purses)) {
    const character = deps.characters.find((c) => c.id === id)
    if (!character || memory.purses.has(id)) continue
    memory.purses.add(id)
    character.character_resources.gold = gold
  }
  if (method === 'character_resources') {
    const id = deps.query?.get('character_id')?.replace(/^eq\./, '')
    const character = deps.characters.find((c) => c.id === id)
    if (!id || !character || !(id in startingKitState.purses)) return undefined
    return ok([{ gold: character.character_resources.gold }])
  }
  // A Player's class or background stays while the kit is granted (save_character_sheet).
  if (method === 'save_character_sheet') {
    const id = String(body.target_character)
    const before = deps.sheets.get(id)?.build ?? {}
    const after = (body.new_build ?? {}) as Record<string, unknown>
    const granted = memory.kits.some((k) => k.character_id === id && k.status === 'granted')
    const moved = before.classKey !== after.classKey || before.backgroundKey !== after.backgroundKey
    return !deps.dm && granted && moved ? refuse('Starting kit granted') : undefined
  }
  // starting_kit_status, as private.starting_kit_block reads it (20270215120000). The seeded
  // purses have no journal rows, so a finished seeded sheet with gold in its purse stands for the
  // gold movements a real one would have; a sheet created in the spec has none.
  memory.seasoned ??= new Set(
    [...deps.sheets].filter(([, sheet]) => sheet.status === 'complete').map(([id]) => id),
  )
  if (method === 'starting_kit_status') {
    const id = String(body.target_character)
    const character = deps.characters.find((c) => c.id === id)
    if (!character || (!deps.dm && character.user_id !== deps.actor))
      return refuse('Forbidden', '42501', 403)
    const kits = memory.kits.filter((k) => k.character_id === id)
    const kit = kits.find((k) => k.status === 'granted') ?? kits.at(-1) ?? null
    const sheet = deps.sheets.get(id)
    const build = sheet?.build ?? {}
    const block =
      memory.blocked.get(id) ??
      (sheet?.status !== 'complete'
        ? 'incomplete'
        : kit?.status === 'granted'
          ? 'granted'
          : !deps.dm && kits.length > 0
            ? 'undone'
            : !deps.dm &&
                (deps.inventory.events.some((e) => e.character_id === id) ||
                  memory.movements.some((m) => m.character_id === id) ||
                  (memory.seasoned.has(id) && character.character_resources.gold > 0))
              ? 'history'
              : !deps.dm && memory.kits.filter((k) => k.owner_id === character.user_id).length >= 4
                ? 'limit'
                : !entryStart(classes, build.classKey) &&
                    !entryStart(backgrounds, build.backgroundKey)
                  ? 'no-kit'
                  : null)
    return ok({
      status: kit ? kit.status : 'none',
      kit_id: kit?.id ?? null,
      granted_at: kit?.granted_at ?? null,
      gold: kit ? kit.gold : null,
      can_claim: block === null,
      blocked: block === 'granted' ? null : block,
      can_undo: deps.dm && kit?.status === 'granted',
    })
  }
  if (
    method !== 'preview_starting_kit' &&
    method !== 'claim_starting_kit' &&
    method !== 'undo_starting_kit' &&
    !(method === 'list_gold_movements' && body.with_starting === true)
  )
    return undefined
  const { stacks, definitions, events } = deps.inventory
  const id = (prefix: string) =>
    `${prefix}-0000-4000-8000-${String(++memory.counter).padStart(12, '0')}`
  const basic = (ref: string) =>
    basicItems.find((item) => item.key === ref && item.source === 'srd')
  const ready = (ref: string) => {
    if (startingKitState.missing.includes(ref)) return false
    const stored = definitions.find((d) => d.basic_key === ref)
    return stored ? !stored.archived : Boolean(basic(ref))
  }
  const view = (start: Start | undefined) =>
    start
      ? {
          options: start.options.map((option) => ({
            ...option,
            items: option.items.map((line) =>
              'choose' in line
                ? {
                    ...line,
                    available: ready(line.default),
                    available_refs: line.choose.filter(ready),
                  }
                : { ...line, available: ready(line.ref) },
            ),
          })),
        }
      : null

  if (method === 'list_gold_movements')
    return ok({
      movements: memory.movements
        .filter((row) => !body.target_character || row.character_id === body.target_character)
        .map((row) => ({
          ...row,
          undone: memory.movements.some((other) => other.reverses_group === row.group_id),
        })),
      next_before: null,
    })

  if (method === 'preview_starting_kit') {
    const kits = [entryStart(classes, body.class_key), entryStart(backgrounds, body.background_key)]
    const refs = kits.flatMap(
      (kit) =>
        kit?.start.options.flatMap((option) =>
          option.items.flatMap((line) => ('choose' in line ? line.choose : [line.ref])),
        ) ?? [],
    )
    return ok({
      class: view(kits[0]?.start),
      background: view(kits[1]?.start),
      // The item names a Player cannot read from the packs. Not sent by the SQL preview yet: the
      // client falls back to the DM's item packs and then to the reference itself.
      names: Object.fromEntries(
        refs.flatMap((ref) => {
          const item = basic(ref)
          return item ? [[ref, item.name]] : []
        }),
      ),
    })
  }

  const characterId = String(body.target_character)
  const character = deps.characters.find((c) => c.id === characterId)
  if (!character) return refuse('Forbidden', '42501', 403)
  const requestId = String(body.request_id ?? '')
  if (!requestId) return refuse('Invalid request', '22023')
  const payload = JSON.stringify([method, characterId, body.choice ?? null])
  const prior = memory.requests.get(requestId)
  if (prior)
    return prior.actor === deps.actor && prior.payload === payload
      ? ok(prior.result)
      : refuse('Request mismatch', '22023')

  if (method === 'undo_starting_kit') {
    if (!deps.dm) return refuse('Forbidden', '42501', 403)
    const kit = memory.kits.find((k) => k.character_id === characterId && k.status === 'granted')
    if (!kit)
      return memory.kits.some((k) => k.character_id === characterId)
        ? refuse('Already undone')
        : refuse('Invalid request', '22023')
    const now = new Date().toISOString()
    const spent = startingKitState.spent
    if (spent) {
      character.character_resources.gold = Math.max(
        0,
        character.character_resources.gold - spent.gold,
      )
      for (const ref of spent.refs) {
        const definition = definitions.find((d) => d.basic_key === ref)
        for (const held of stacks.filter(
          (s) => s.character_id === characterId && s.definition_id === definition?.id,
        )) {
          held.quantity = 0
          held.equipped_slot = null
        }
      }
    }
    const back: { definition_id: string; qty: number }[] = []
    const gone: { definition_id: string; qty: number }[] = []
    for (const given of kit.items) {
      const held = stacks.filter(
        (s) =>
          s.character_id === characterId &&
          s.definition_id === given.definition_id &&
          s.source === 'player' &&
          s.quantity > 0,
      )
      let took = 0
      for (const stack of held) {
        const part = Math.min(stack.quantity, given.qty - took)
        if (part <= 0) break
        stack.quantity -= part
        stack.equipped_slot = stack.quantity > 0 ? stack.equipped_slot : null
        stack.revision += 1
        took += part
        events.unshift({
          id: id('a2000000'),
          character_id: characterId,
          item_id: stack.id,
          actor_id: deps.actor,
          kind: 'undo',
          quantity_delta: -part,
          after_value: { quantity: stack.quantity, definition_id: stack.definition_id },
          undo_of: null,
          undone_by: null,
          created_at: now,
          kit_id: kit.id,
        })
      }
      const grant = events.find(
        (e) => e.kit_id === kit.id && e.kind === 'grant' && e.item_id === given.item_id,
      )
      if (grant && took > 0) grant.undone_by = events[0]!.id
      if (took) back.push({ definition_id: given.definition_id, qty: took })
      if (given.qty > took) gone.push({ definition_id: given.definition_id, qty: given.qty - took })
    }
    const resources = character.character_resources
    const goldBack = Math.min(kit.gold, resources.gold)
    resources.gold -= goldBack
    resources.revision += 1
    if (goldBack > 0) {
      const granted = memory.movements.find((row) => row.group_id === kit.id)
      memory.movements.unshift({
        id: id('b2000000'),
        character_id: characterId,
        character_name: character.name,
        kind: 'undo',
        delta: -goldBack,
        balance_after: resources.gold,
        group_id: requestId,
        reverses_group: kit.id,
        reason: granted?.reason ?? null,
        reconstructed: false,
        created_at: now,
      })
    }
    kit.status = 'undone'
    const result = {
      kit_id: kit.id,
      items_back: back,
      items_gone: gone,
      gold_back: goldBack,
      gold_short: kit.gold - goldBack,
    }
    memory.requests.set(requestId, { actor: deps.actor, payload, result })
    return ok(result)
  }

  // claim_starting_kit, checks in the SQL's order.
  if (!deps.dm && character.user_id !== deps.actor) return refuse('Forbidden', '42501', 403)
  const sheet = deps.sheets.get(characterId)
  if (sheet?.status !== 'complete') return refuse('Sheet incomplete')
  if (startingKitState.refuseClaim) {
    const message = startingKitState.refuseClaim
    startingKitState.refuseClaim = null
    const reasons: Record<string, string> = {
      'Starting kit limit': 'limit',
      'Not a new character': 'history',
    }
    if (reasons[message]) memory.blocked.set(characterId, reasons[message])
    return refuse(message)
  }
  if (startingKitState.failClaims > 0) {
    startingKitState.failClaims -= 1
    return { status: 503, body: { message: 'Service unavailable' } }
  }
  if (
    memory.kits.some((k) => k.character_id === characterId && (k.status === 'granted' || !deps.dm))
  )
    return refuse('Already granted')
  if (!deps.dm && events.some((e) => e.character_id === characterId))
    return refuse('Not a new character')
  if (!deps.dm && memory.kits.filter((k) => k.owner_id === character.user_id).length >= 4)
    return refuse('Starting kit limit')
  const classKit = entryStart(classes, sheet.build.classKey)
  const backgroundKit = entryStart(backgrounds, sheet.build.backgroundKey)
  if (!classKit && !backgroundKit) return refuse('No starting kit')
  const choice = (body.choice ?? {}) as Record<string, unknown>
  const picks = (choice.picks ?? {}) as Record<string, Record<string, string> | undefined>
  const resolve = (kit: ReturnType<typeof entryStart>, side: 'class' | 'background') => {
    const option = choice[`${side}_option`]
    const sidePicks = picks[side] ?? {}
    if (!kit) return option == null && Object.keys(sidePicks).length === 0 ? [] : null
    const chosen = kit.start.options.find((item) => item.id === option)
    if (!chosen) return null
    for (const key of Object.keys(sidePicks)) {
      const line = chosen.items.find((item) => item.id === key)
      if (!line || !('choose' in line) || !line.choose.includes(sidePicks[key]!)) return null
    }
    return [
      {
        gold: chosen.gold,
        option: chosen.id,
        lines: chosen.items.map((line) => ({
          side,
          line: line.id,
          ref: 'choose' in line ? (sidePicks[line.id] ?? line.default) : line.ref,
          qty: line.qty,
          equip: 'choose' in line ? null : (line.equip ?? null),
        })),
      },
    ]
  }
  const classSide = resolve(classKit, 'class')
  const backgroundSide = resolve(backgroundKit, 'background')
  if (!classSide || !backgroundSide) return refuse('Invalid request', '22023')
  const sides = [...classSide, ...backgroundSide]

  const kitId = requestId
  const now = new Date().toISOString()
  const event = (stack: Stack, kind: string, delta: number) =>
    events.unshift({
      id: id('a1000000'),
      character_id: characterId,
      item_id: stack.id,
      actor_id: deps.actor,
      kind,
      quantity_delta: delta,
      after_value: {
        quantity: stack.quantity,
        revision: stack.revision,
        definition_id: stack.definition_id,
      },
      undo_of: null,
      undone_by: null,
      created_at: now,
      kit_id: kitId,
    })
  const given: (Record<string, unknown> & { stack: Stack; equip: string | null })[] = []
  const missing: Record<string, unknown>[] = []
  for (const line of sides.flatMap((side) => side.lines)) {
    const item = basic(line.ref)
    let definition = definitions.find((d) => d.basic_key === line.ref)
    if (!ready(line.ref) || (!definition && !item)) {
      missing.push({ side: line.side, line: line.line, ref: line.ref, qty: line.qty })
      continue
    }
    if (!definition) {
      definition = {
        id: id('c1000000'),
        campaign_id: deps.campaignId,
        name: item!.name.es,
        description: '',
        translations: {
          en: { name: item!.name.en, description: '' },
          es: { name: item!.name.es, description: '' },
        },
        category: item!.category,
        icon: item!.icon,
        rarity: item!.rarity ?? 'common',
        slot_kind: item!.slot_kind,
        properties: item!.properties,
        weight_lb: item!.weightLb,
        weight_tenths: Math.round(item!.weightLb * 10),
        value_gp: item!.costCp / 100,
        origin: 'srd',
        archived: false,
        created_by: deps.actor,
        revision: 0,
        basic_key: line.ref,
        is_template: false,
        image_path: null,
      }
      definitions.push(definition)
    }
    const stack: Stack = {
      id: id('91000000'),
      campaign_id: deps.campaignId,
      character_id: characterId,
      definition_id: definition.id,
      quantity: line.qty,
      equipped_slot: null,
      source: 'player',
      notes: '',
      revision: 0,
    }
    stacks.push(stack)
    event(stack, 'grant', line.qty)
    given.push({ ...line, definition_id: definition.id, item_id: stack.id, stack })
  }
  // Armour, then the shield, then the weapon; an occupied slot stays as it is.
  const worn = new Set<string>()
  for (const slot of ['body', 'off_hand', 'main_hand']) {
    const line = given.find((g) => g.equip === slot)
    if (!line) continue
    if (stacks.some((s) => s.character_id === characterId && s.equipped_slot === slot)) continue
    let target = line.stack
    if (target.quantity > 1) {
      target.quantity -= 1
      target.revision += 1
      target = { ...target, id: id('91000000'), quantity: 1, revision: 0 }
      stacks.push(target)
    }
    target.equipped_slot = slot
    target.revision += 1
    event(target, 'equip', 0)
    worn.add(`${line.side}:${line.line}`)
  }
  const gold = Math.round(sides.reduce((sum, side) => sum + side.gold, 0) * 100) / 100
  if (gold > 0) {
    character.character_resources.gold += gold
    character.character_resources.revision += 1
    memory.movements.unshift({
      id: id('b1000000'),
      character_id: characterId,
      kind: 'starting',
      delta: gold,
      balance_after: character.character_resources.gold,
      group_id: kitId,
      reason: [classKit?.entry.name_es, backgroundKit?.entry.name_es].filter(Boolean).join(' · '),
      character_name: character.name,
      reverses_group: null,
      reconstructed: false,
      created_at: now,
    })
  }
  memory.kits.push({
    id: kitId,
    granted_at: now,
    character_id: characterId,
    owner_id: character.user_id,
    status: 'granted',
    items: given.map((g) => ({
      definition_id: String(g.definition_id),
      qty: Number(g.qty),
      item_id: String(g.item_id),
    })),
    gold,
  })
  const result = {
    kit_id: kitId,
    character_id: characterId,
    status: 'granted',
    class_option: classSide[0]?.option ?? null,
    background_option: backgroundSide[0]?.option ?? null,
    items: given.map(({ stack: _stack, ...rest }) => ({
      ...rest,
      equipped: worn.has(`${rest.side}:${rest.line}`),
    })),
    missing,
    gold,
    armor_class: sheet.armor_class,
  }
  memory.requests.set(requestId, { actor: deps.actor, payload, result })
  return ok(result)
}
