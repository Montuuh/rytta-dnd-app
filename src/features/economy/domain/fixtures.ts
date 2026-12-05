import { defaultCharter, type Definition, type Snapshot } from './snapshot'

/** Builders for rule tests: a plain snapshot and the pieces rules read. Test data, not live data. */
export const id = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export const snapshotOf = (patch: Partial<Snapshot> = {}): Snapshot => ({
  version: 1,
  generated_at: '2026-12-03T10:00:00Z',
  since: null,
  partial: [],
  campaign: { party_level: 5, level_since: null, suggested_level: null },
  charter: defaultCharter,
  characters: [],
  holdings: [],
  definitions: [],
  pack_bases: [],
  shops: [],
  listings: [],
  flows: [],
  level_history: [],
  quests: { rumour: 0, active: 0, completed: 0, failed: 0 },
  acknowledgements: [],
  ...patch,
})

export const character = (n: number, patch: Partial<Snapshot['characters'][number]> = {}) => ({
  id: id('c', n),
  name: `Hero ${n}`,
  status: 'active' as const,
  level: 5,
  gold: 790,
  ...patch,
})

export const definition = (n: number, patch: Partial<Definition> = {}): Definition => ({
  id: id('d', n),
  revision: 1,
  name: `Item ${n}`,
  translations: null,
  category: 'gear',
  rarity: 'common',
  value_gp: null,
  basic_key: null,
  origin: 'dm',
  is_template: false,
  archived: false,
  properties: {},
  pack: null,
  ...patch,
})

export const shop = (n: number, patch: Partial<Snapshot['shops'][number]> = {}) => ({
  id: id('a', n),
  revision: 1,
  name: `Shop ${n}`,
  kind: null,
  visibility: 'party' as const,
  mode: 'auto' as const,
  resale_percent: 50,
  is_open: true,
  access: [],
  modifiers: [],
  ...patch,
})

export const listing = (
  n: number,
  shopN: number,
  definitionN: number,
  price: number,
  patch = {},
) => ({
  id: id('b', n),
  revision: 1,
  shop_id: id('a', shopN),
  definition_id: id('d', definitionN),
  price,
  stock: null,
  visibility: 'shop' as const,
  access: [],
  ...patch,
})

export const holding = (
  characterN: number,
  definitionN: number,
  quantity = 1,
  source: 'dm' | 'shop' | 'player' = 'dm',
) => ({
  character_id: id('c', characterN),
  definition_id: id('d', definitionN),
  source,
  quantity,
})
