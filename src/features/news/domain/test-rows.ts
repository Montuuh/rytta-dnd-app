import { parseNewsRow, type NewsKind, type NewsRow } from './news'

// Test data for the news unit tests; never imported by the app.
let serial = 0
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const campaignId = id(900)
export const characterId = id(901)

const payloads: Record<NewsKind, Record<string, unknown>> = {
  kit_undone: { items_back: 3, gold_back: 10 },
  order_decided: { status: 'completed', order_kind: 'purchase', shop_name: 'La Forja', total: 25 },
  proposal_decided: { status: 'accepted', proposal_kind: 'new', item_name: 'Amuleto' },
  trade_ended: {
    status: 'completed',
    trade_id: id(800),
    partner_name: 'Iván',
    got: [{ name: 'Daga', quantity: 1 }],
  },
  trade_invited: { trade_id: id(800), partner_name: 'Iván' },
  item_received: {
    items: [
      {
        event_id: id(700),
        item_id: id(701),
        definition_id: id(702),
        name: 'Espada larga +1',
        quantity: 1,
      },
    ],
    more: 0,
  },
  item_removed: {
    items: [{ event_id: id(710), item_id: id(711), name: 'Antorcha', quantity: -2 }],
  },
  gold_changed: {
    delta: 50,
    balance_after: 182,
    reason: 'Recompensa del alcalde',
    movement: 'award',
    group_id: id(600),
  },
  quest_revealed: {},
  quest_changed: {},
  shop_opened: {},
  chronicle_revealed: { subjects: [{ type: 'person', id: id(500) }] },
  level_available: { level: 4 },
  rest_resolved: { rest_kind: 'long', status: 'done' },
  item_revealed: {},
  stash_left: {
    items: [
      { event_id: id(720), item_id: id(721), definition_id: id(722), name: 'Farol', quantity: 1 },
      { event_id: id(730), item_id: id(731), definition_id: id(732), name: 'Poción', quantity: 3 },
    ],
    gold: { delta: 120, reason: null },
  },
}

const modules: Record<NewsKind, string> = {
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
  item_revealed: 'inventory',
}

/** A raw row as `list_my_news` answers it. */
export function rawRow(kind: NewsKind, overrides: Record<string, unknown> = {}) {
  const at = '2026-12-14T20:42:00.123456+00:00'
  return {
    id: id(++serial),
    kind,
    module: modules[kind],
    character_id: kind === 'stash_left' ? null : characterId,
    character_name: kind === 'stash_left' ? null : 'Bruna',
    actor_name: 'Olga',
    subject_id: kind === 'stash_left' ? null : id(400),
    subject: { title: 'El pozo seco', picture_path: null },
    payload: payloads[kind],
    created_at: at,
    updated_at: at,
    session: null,
    seen: false,
    card_pending: kind === 'item_received' || kind === 'stash_left',
    undone: false,
    ...overrides,
  }
}

export function row(kind: NewsKind, overrides: Record<string, unknown> = {}): NewsRow {
  const parsed = parseNewsRow(rawRow(kind, overrides))
  if (!parsed) throw new Error(`Test row of kind ${kind} does not parse`)
  return parsed
}
