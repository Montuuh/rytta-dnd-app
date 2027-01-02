import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog, GlossaryContextValue, GlossaryEntry } from '@/features/glossary'
import type { Campaign, useCampaignView } from '@/features/campaigns'
import type { ConnectionPhase } from '@/shared/lib/connection'
import { rankSearch } from '../domain/rank'
import type { SearchDocs, SearchKindSource } from './types'

const uuid = (at: number) => `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`
const user = uuid(1)
const player = uuid(2)
const campaignId = uuid(3)
const [ilse, tomas] = [uuid(10), uuid(11)]
/** Every kind holds one thing with this word, which only the DM may find. */
const secret = 'quimera'

type CampaignView = ReturnType<typeof useCampaignView>
type Recorded = {
  queryKey: QueryKey
  queryFn?: unknown
  enabled?: unknown
  staleTime?: unknown
  refetchInterval?: unknown
}
const now = vi.hoisted(() => ({
  campaign: {} as unknown,
  view: {} as unknown,
  glossary: null as unknown,
  phase: 'live' as string,
  recorded: [] as unknown[],
  requests: [] as string[],
  answers: {} as Record<string, unknown>,
}))

vi.mock('@/shared/lib/config', () => ({
  config: {
    VITE_DATA_MODE: 'supabase',
    VITE_SUPABASE_URL: 'https://example.test',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'key',
  },
}))
vi.mock('@/shared/api/supabase', () => {
  /** A request is counted when it is awaited, whatever filters it went through. */
  const request = (name: string) => {
    const builder: object = new Proxy(
      {},
      {
        get: (_target, step) => {
          if (step !== 'then') return () => builder
          return (resolve: (answer: unknown) => void) => {
            now.requests.push(name)
            resolve({ data: now.answers[name] ?? null, error: null })
          }
        },
      },
    )
    return builder
  }
  const db = { rpc: request, from: request }
  return { getSupabase: () => db, activeSchema: () => 'public' }
})
vi.mock('@tanstack/react-query', async (original) => {
  const actual = await original<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: (options: Parameters<typeof actual.useQuery>[0]) => {
      now.recorded.push(options)
      return actual.useQuery(options)
    },
    useQueries: (options: { queries: readonly unknown[] }) => {
      now.recorded.push(...options.queries)
      return actual.useQueries(options as never)
    },
  }
})
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'es', resolvedLanguage: 'es' },
  }),
}))
vi.mock('@/features/auth', async (original) => ({
  ...(await original<typeof import('@/features/auth')>()),
  useAuth: () => ({ state: { user: { id: user } } }),
}))
vi.mock('@/features/campaigns', async (original) => ({
  ...(await original<typeof import('@/features/campaigns')>()),
  useCampaign: () => now.campaign,
  useCampaignView: () => now.view,
}))
vi.mock('@/features/glossary', async (original) => ({
  ...(await original<typeof import('@/features/glossary')>()),
  useGlossary: () => now.glossary,
  useClassName: () => (_cat: string, key: string) => key,
}))
vi.mock('@/shared/lib/connection-context', async (original) => ({
  ...(await original<typeof import('@/shared/lib/connection-context')>()),
  useConnectionPhase: () => now.phase,
}))

const { useSearchDocs } = await import('./use-search-docs')

const definition = (at: number, name: string, over = {}) => ({
  id: uuid(at),
  campaign_id: campaignId,
  name,
  category: 'gear',
  icon: 'box',
  rarity: 'common',
  weight_tenths: 0,
  description: '',
  slot_kind: 'none',
  properties: {},
  origin: 'dm',
  archived: false,
  created_by: null,
  revision: 1,
  ...over,
})
const member = (id: string, name: string, over = {}) => ({
  id,
  name,
  is_own: false,
  is_assigned: true,
  shares_live: false,
  sheet_status: 'complete',
  class_key: 'wizard',
  class_label: null,
  level: 3,
  current_hp: null,
  max_hp: null,
  temp_hp: null,
  armor_class: null,
  exhaustion: null,
  conditions: null,
  ...over,
})
const objective = (at: number, body: string, visible: boolean) => ({
  id: uuid(at),
  body,
  visible,
  done: false,
  changed_at: null,
})
const quest = (at: number, title: string, over = {}) => ({
  id: uuid(at),
  title,
  summary: '',
  status: 'active',
  changed_at: null,
  objectives: [],
  ...over,
})
const person = (at: number, name: string, over = {}) => ({
  id: uuid(at),
  name,
  aliases: [],
  role: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  archived: false,
  revision: 1,
  updated_at: '',
  updated_by: null,
  note: null,
  facts: [],
  ...over,
})
const combatant = (at: number, name: string, over = {}) => ({
  id: uuid(at),
  kind: 'character',
  side: 'party',
  name,
  in_turn_order: true,
  is_active: false,
  is_own: false,
  can_act: false,
  defeated: false,
  conditions: [],
  ...over,
})
const pack = {
  id: uuid(90),
  ref: 'aaaaaaaa',
  slug: 'srd',
  title_en: 'SRD',
  title_es: 'SRD',
  srd: true,
  version: 1,
  enabled: true,
  hidden: [],
}

/** What the server answers: the DM's payloads carry the secrets, a Player's never do. */
function answersFor(role: 'player' | 'dm'): Record<string, unknown> {
  const dm = role === 'dm'
  const rope = definition(20, 'Cuerda del faro')
  return {
    characters: [
      {
        id: ilse,
        campaign_id: campaignId,
        user_id: dm ? player : user,
        name: 'Ilse',
        character_resources: [{ gold: 5, water_units: 0, rations: 0, exhaustion: 0, revision: 1 }],
      },
    ],
    inventory_items: [
      {
        id: uuid(30),
        campaign_id: campaignId,
        character_id: ilse,
        definition_id: rope.id,
        quantity: 1,
        equipped_slot: null,
        source: 'dm',
        notes: '',
        revision: 1,
      },
    ],
    // Players also get definitions nobody handed them; the DM, the whole storeroom.
    item_definitions: [rope, definition(21, `Colmillo de ${secret}`)],
    inventory_events: [],
    character_sheets: {
      level: 3,
      armor_class: 12,
      portrait_path: null,
      str: 10,
      dex: 10,
      str_bonus: 0,
      dex_bonus: 0,
      class_key: 'wizard',
    },
    character_resources: { gold: 5 },
    list_quests: {
      dm,
      quests: [
        quest(40, 'Fuego en el faro', {
          note: dm ? `La ${secret} paga` : null,
          objectives: [
            objective(41, 'Hablar con la farera', true),
            ...(dm ? [objective(42, `Cazar a la ${secret}`, false)] : []),
          ],
        }),
        ...(dm ? [quest(43, `El trato con la ${secret}`, { published: false })] : []),
      ],
    },
    get_chronicles: {
      dm,
      revision: 1,
      episodes: [],
      people: [
        person(50, 'Farera del faro', { note: dm ? `Sirve a la ${secret}` : null }),
        ...(dm ? [person(51, `Madre ${secret}`, { dm_only: true })] : []),
      ],
    },
    get_storefront: {
      character_id: ilse,
      gold: 5,
      shops: [
        {
          id: uuid(60),
          name: 'Tienda del faro',
          description: '',
          mode: 'auto',
          is_open: true,
          resale_percent: 0,
          modifier: 0,
          buyback: {},
          listings: [],
        },
      ],
    },
    get_shop_admin: {
      characters: [],
      items: [],
      pending_orders: 0,
      shops: [
        {
          id: uuid(61),
          name: `Bazar ${secret}`,
          description: '',
          visibility: 'hidden',
          mode: 'auto',
          resale_percent: 0,
          is_open: true,
          revision: 1,
          access: [],
          modifiers: [],
          listings: [],
        },
      ],
    },
    get_party_overview: [
      member(ilse, 'Ilse', { is_own: !dm, conditions: ['grappled'], exhaustion: 0 }),
      member(tomas, 'Tomás', dm ? { conditions: ['poisoned'], exhaustion: 0 } : {}),
    ],
    get_combat_state: {
      viewer: { role },
      encounter: { id: uuid(70), name: 'Faro', status: 'active', round: 1, revision: 1 },
      combatants: [
        combatant(71, 'Ilse', { is_active: true, character_id: ilse, is_own: !dm }),
        ...(dm ? [combatant(72, secret, { kind: 'npc', side: 'enemy', hidden: true })] : []),
      ],
    },
    list_combatant_templates: [
      {
        id: uuid(80),
        name: `Cría de ${secret}`,
        side: 'enemy',
        max_hp: 9,
        armor_class: 12,
        initiative_bonus: 0,
        legendary_max: 0,
        notes: 'Nota del DM',
        revision: 1,
      },
    ],
    get_campaign_creature_packs: [pack],
    get_campaign_creature_pack: { version: 1, rows: [] },
  }
}

const entry = (over: Partial<GlossaryEntry>): GlossaryEntry => ({
  id: 'condition.grappled',
  category: 'condition',
  source: 'srd',
  edition: '2024',
  name: 'Agarrado',
  otherName: 'Grappled',
  aliases: [],
  otherAliases: [],
  autolink: true,
  ...over,
})
const grappled = entry({})
const catalog = {
  entries: [grappled],
  byId: new Map([
    [grappled.id, grappled],
    // What the campaign hid stays readable by id for who already has it.
    ['rule.hidden', entry({ id: 'rule.hidden', category: 'rule', name: `Regla ${secret}` })],
  ]),
} as unknown as Catalog
const glossary = (over: Partial<GlossaryContextValue> = {}) =>
  ({
    catalog,
    bodies: null,
    bodiesError: false,
    indexError: false,
    homebrewError: null,
    pagePath: null,
    retry: vi.fn(),
    requestBodies: vi.fn(),
    ...over,
  }) as unknown as GlossaryContextValue

const everyModule = [
  'party',
  'inventory',
  'shops',
  'quests',
  'chronicles',
  'combat',
  'tabletop',
  'glossary',
]
const dmReads = [
  'get_shop_admin',
  'list_combatant_templates',
  'get_campaign_creature_packs',
  'get_campaign_creature_pack',
]

const asPlayer = (modules = everyModule) => {
  now.campaign = { id: campaignId, role: 'player', player_modules: modules } as unknown as Campaign
  now.view = {
    playerPreview: false,
    previewUserId: null,
    previewLabel: null,
  } satisfies CampaignView
  now.answers = answersFor('player')
}
const asDm = () => {
  now.campaign = { id: campaignId, role: 'dm', player_modules: everyModule } as unknown as Campaign
  now.view = {
    playerPreview: false,
    previewUserId: null,
    previewLabel: null,
  } satisfies CampaignView
  now.answers = answersFor('dm')
}
/** `useCampaign` already says `player` in Player view; the session is still the DM's. */
const asPreview = (previewUserId: string | null, modules = everyModule) => {
  asDm()
  now.campaign = { id: campaignId, role: 'player', player_modules: modules } as unknown as Campaign
  now.view = { playerPreview: true, previewUserId, previewLabel: null } satisfies CampaignView
}

let cache: QueryClient
function render(open = true): SearchDocs {
  now.recorded = []
  const report = vi.fn<(docs: SearchDocs) => void>()
  const Probe = () => {
    report(useSearchDocs({ open, query: '' }))
    return null
  }
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: cache },
      createElement(
        MemoryRouter,
        { initialEntries: [`/campaign/${campaignId}/combat`] },
        createElement(Probe),
      ),
    ),
  )
  return report.mock.lastCall![0]
}
/**
 * Opens the search and answers it until nothing more is asked. Without a DOM no effect runs, so
 * the queries each render left enabled are run here, through the same cache and stale times.
 */
async function open(): Promise<{ result: SearchDocs; requests: string[] }> {
  now.requests = []
  for (let round = 0; round < 6; round += 1) {
    render()
    const before = now.requests.length
    const enabled = (now.recorded as Recorded[]).filter((options) => options.enabled !== false)
    // One at a time and without retries: a read that fails fails the test.
    for (const options of enabled) await cache.fetchQuery({ ...options, retry: false } as never)
    if (now.requests.length === before) break
  }
  return { result: render(), requests: now.requests }
}
const kinds = (result: SearchDocs) => result.sources.map((source) => source.kind)
const source = (result: SearchDocs, kind: SearchKindSource['kind']) =>
  result.sources.find((one) => one.kind === kind)
const found = (result: SearchDocs, query: string) =>
  rankSearch(result.docs, query, { role: result.role, pending: result.pending })
const fail = (fn: string, message: string) => {
  for (const query of cache.getQueryCache().getAll())
    if (JSON.stringify(query.queryKey).includes(fn))
      query.setState({ status: 'error', error: new Error(message), fetchStatus: 'idle' })
}

beforeEach(() => {
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  now.glossary = glossary()
  now.phase = 'live' satisfies ConnectionPhase
})
afterEach(() => cache.clear())

describe('RYT-257 sources: what is requested', () => {
  it('asks for nothing, and answers nothing from the cache, while the search is closed', async () => {
    for (const enter of [asPlayer, asDm, () => asPreview(player)]) {
      enter()
      await open()
      const closed = render(false)
      expect((now.recorded as Recorded[]).every((options) => options.enabled === false)).toBe(true)
      expect(closed).toMatchObject({ sources: [], docs: [], pending: [] })
      expect(closed.idle).toMatchObject({ party: null, combat: null, catalog: null })
      cache.clear()
    }
  })

  it('costs a Player 12 requests cold, and none within the next minute', async () => {
    asPlayer()
    const cold = await open()
    expect([...cold.requests].sort()).toEqual(
      [
        'characters',
        'inventory_items',
        'item_definitions',
        'inventory_events',
        'character_sheets',
        'character_resources',
        'get_storeroom_notes',
        'list_quests',
        'get_chronicles',
        'get_storefront',
        'get_party_overview',
        'get_combat_state',
      ].sort(),
    )
    expect((await open()).requests).toEqual([])
  })

  it('costs the DM 10 requests cold, and none within the next minute', async () => {
    asDm()
    const cold = await open()
    expect([...cold.requests].sort()).toEqual(
      [
        'item_definitions',
        'get_storeroom_notes',
        'list_quests',
        'get_chronicles',
        'get_shop_admin',
        'get_party_overview',
        'get_combat_state',
        'list_combatant_templates',
        'get_campaign_creature_packs',
        'get_campaign_creature_pack',
      ].sort(),
    )
    expect((await open()).requests).toEqual([])
  })

  it('never polls while it is open', async () => {
    for (const enter of [asPlayer, asDm]) {
      enter()
      await open()
      for (const options of now.recorded as Recorded[]) {
        expect(options.refetchInterval || false, JSON.stringify(options.queryKey)).toBe(false)
        expect(options.staleTime).toBeGreaterThanOrEqual(60_000)
      }
      cache.clear()
    }
  })

  it('never calls a DM read for a Player nor in Player view', async () => {
    asPlayer()
    const played = await open()
    cache.clear()
    asPreview(player)
    const previewed = await open()
    for (const { requests } of [played, previewed])
      expect(requests.filter((name) => dmReads.includes(name))).toEqual([])
  })

  it('asks nothing for the modules the DM turned off', async () => {
    asPlayer(['party'])
    const { result, requests } = await open()
    expect(requests.sort()).toEqual(['characters', 'get_party_overview'])
    expect(kinds(result)).toEqual(['rule', 'character', 'go'])
  })
})

describe('RYT-257 sources: who finds what', () => {
  it('gives the DM every kind of theirs, hidden things marked and private notes left out', async () => {
    asDm()
    const { result } = await open()
    expect(kinds(result)).toEqual([
      'rule',
      'house',
      'creature',
      'store',
      'quest',
      'person',
      'shop',
      'character',
      'go',
    ])
    const { best, groups } = found(result, secret)
    const names = [best, ...groups.flatMap((group) => group.rows)].map((doc) => doc?.name)
    expect(names.sort()).toEqual(
      [
        `Bazar ${secret}`,
        `Colmillo de ${secret}`,
        `Cría de ${secret}`,
        `El trato con la ${secret}`,
        `Madre ${secret}`,
      ].sort(),
    )
    expect(JSON.stringify(result.docs)).not.toMatch(/paga|Sirve|Cazar|Nota del DM/)
  })

  it('gives a Player their things and never what is not theirs', async () => {
    asPlayer()
    const { result } = await open()
    expect(kinds(result)).toEqual([
      'rule',
      'house',
      'item',
      'quest',
      'person',
      'shop',
      'character',
      'go',
    ])
    expect(found(result, 'faro').found).toBe(4)
    expect(found(result, secret)).toMatchObject({ state: 'none', found: 0 })
    expect(JSON.stringify(result.docs)).not.toContain(secret)
    expect(result.idle.party?.map((row) => row.id)).toEqual([ilse])
  })

  it('in Player view finds what that Player would, over the warm cache of the DM', async () => {
    asDm()
    await open()
    asPreview(player)
    const { result, requests } = await open()
    expect(requests).not.toContain('get_shop_admin')
    expect(kinds(result)).toEqual([
      'rule',
      'house',
      'item',
      'quest',
      'person',
      'shop',
      'character',
      'go',
    ])
    expect(found(result, 'faro').found).toBe(4)
    expect(found(result, secret)).toMatchObject({ state: 'none', found: 0 })
    expect(JSON.stringify([result.docs, result.idle.combat])).not.toContain(secret)
    expect(result.idle).toMatchObject({ preview: { characterId: ilse }, go: [] })
    expect(result.idle.party).toMatchObject([{ id: ilse, is_own: true }])
    expect(result.idle.combat?.combatants).toMatchObject([{ name: 'Ilse', is_own: true }])
  })

  it('without a Player chosen has no items, no shops and no moment of anyone', async () => {
    asPreview(null)
    const { result, requests } = await open()
    expect(requests).not.toContain('characters')
    expect(kinds(result)).toEqual(['rule', 'house', 'quest', 'person', 'character', 'go'])
    expect(result.idle).toMatchObject({ preview: { characterId: null }, party: [] })
    expect(result.idle.combat?.combatants).toMatchObject([{ is_own: false }])
  })

  it('drops the kinds of a module turned off while it is open, whatever the cache holds', async () => {
    asPlayer()
    expect(found((await open()).result, 'cuerda').found).toBe(1)
    asPlayer(['party'])
    const after = render()
    expect(kinds(after)).toEqual(['rule', 'character', 'go'])
    expect(found(after, 'cuerda').found).toBe(0)
    expect(after.idle.combat).toBeNull()
  })
})

describe('RYT-257 sources: slow, refused and broken reads', () => {
  it('names what is still loading', () => {
    asPlayer()
    const first = render()
    expect(first.pending).toEqual(['item', 'quest', 'person', 'shop', 'character'])
    now.glossary = glossary({ catalog: null })
    expect(render().pending).toContain('rule')
  })

  it('drops a refused kind in silence, its cache included', async () => {
    asPlayer()
    await open()
    fail('"quests"', 'forbidden')
    const result = render()
    expect(source(result, 'quest')).toMatchObject({ status: 'refused', docs: [] })
    expect(result.pending).toEqual([])
    expect(found(result, 'fuego').found).toBe(0)
  })

  it('offers Retry for any other failure and keeps what had loaded', async () => {
    asPlayer()
    await open()
    fail('"chronicles"', 'unavailable')
    const person = source(render(), 'person')!
    expect(person.status).toBe('error')
    expect(person.docs).toHaveLength(1)
    expect(person.retry).toBeTypeOf('function')
  })

  it('offline searches what is loaded and neither waits nor complains', async () => {
    asPlayer()
    now.phase = 'offline'
    const cold = render()
    expect(cold.pending).toEqual([])
    expect(cold.sources.every((one) => one.status === 'ready')).toBe(true)
    expect(found(cold, 'agarrado').best?.name).toBe('Agarrado')
    now.phase = 'live'
    await open()
    now.phase = 'offline'
    fail('"quests"', 'unavailable')
    const warm = render()
    expect(warm.offline).toBe(true)
    expect(source(warm, 'quest')).toMatchObject({ status: 'ready' })
    expect(found(warm, 'fuego').found).toBe(1)
  })
})
