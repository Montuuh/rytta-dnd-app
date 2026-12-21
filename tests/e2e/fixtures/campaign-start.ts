import { readFileSync } from 'node:fs'

// RYT-246: the RPCs of a campaign created with the new flow, following 20270211120000_campaign_ready_to_play:
// create_campaign_with_content (modules, cover, basic_items, item_language, request_id),
// count_basic_items, get_campaign_start, update_campaign_start and undo_starter_items.
// A call with none of the five new arguments creates the campaign as before: Party only, no
// start record. The basic set is the 200 bundled basic items, as the server brings them in.

export type Reply = { data: unknown } | { error: string; status?: number }

type BasicItem = {
  key: string
  name: { en: string; es: string }
  category: string
  icon: string
  slot_kind: string
  weightLb: number
  costCp?: number
  properties: Record<string, unknown>
}
const file = (name: string) =>
  JSON.parse(readFileSync(`tests/fixtures/srd/items/${name}.json`, 'utf8')) as unknown
const basicItems = (file('basic-items') as { items: BasicItem[] }).items.filter(
  (item) => !['treasure', 'quest'].includes(item.category),
)
const descriptions = { en: file('basic-items.en'), es: file('basic-items.es') } as Record<
  'en' | 'es',
  Record<string, string>
>

const covers = ['city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark']

type Start = {
  starter_item_ids: string[]
  starter_notice: 'open' | 'closed' | 'undone'
  prep_hidden: boolean
  session_started: boolean
}
export type CreatedCampaign = {
  id: string
  name: string
  description: string
  created_at: string
  role: string
  cover: string | null
  player_modules: string[]
  party_level: null
}
type StoreroomRow = Record<string, unknown> & { id: string }

const invalid: Reply = { error: 'Invalid request' }
const forbidden: Reply = { error: 'Forbidden', status: 403 }
const isChoice = (chosen: unknown): chosen is { pack: string; category: string }[] =>
  Array.isArray(chosen) &&
  chosen.length <= 200 &&
  chosen.every((entry) => typeof entry?.pack === 'string' && typeof entry?.category === 'string')

export function campaignStartMock(options: {
  /** The storeroom rows of the inventory fixture; the basic set is pushed into them. */
  definitions: StoreroomRow[]
  /** The signed-in account, who owns what it creates. */
  userId: string
  addCampaign: (campaign: CreatedCampaign) => void
}) {
  const starts = new Map<string, Start>()
  const requests = new Map<string, { user: string; campaign: string }>()
  let created = 0
  let itemCounter = 0
  const state = { openOrders: false }

  const view = (id: string) => {
    const start = starts.get(id)
    if (!start) return null
    const live = (row: StoreroomRow) => row.campaign_id === id && !row.archived
    return {
      starter_count: start.starter_item_ids.length,
      starter_live: options.definitions.filter(
        (row) => live(row) && start.starter_item_ids.includes(row.id),
      ).length,
      starter_notice: start.starter_notice,
      prep_hidden: start.prep_hidden,
      storeroom_live: options.definitions.filter(live).length,
      session_started: start.session_started,
    }
  }
  const bringIn = (campaign: string, language: 'en' | 'es') => {
    const ids: string[] = []
    for (const item of basicItems) {
      const id = `81000000-0000-4000-8000-${String(++itemCounter).padStart(12, '0')}`
      ids.push(id)
      const weight = Number(item.weightLb ?? 0)
      options.definitions.push({
        id,
        campaign_id: campaign,
        name: item.name[language],
        category: item.category,
        icon: item.icon,
        rarity: 'common',
        weight_tenths: Math.round(weight * 10),
        weight_lb: weight,
        value_gp: item.costCp === undefined ? null : item.costCp / 100,
        description: descriptions[language][item.key] ?? '',
        slot_kind: item.slot_kind,
        properties: item.properties,
        origin: 'srd',
        archived: false,
        created_by: options.userId,
        revision: 0,
        translations: {
          en: { name: item.name.en, description: descriptions.en[item.key] ?? '' },
          es: { name: item.name.es, description: descriptions.es[item.key] ?? '' },
        },
        basic_key: item.key,
        is_template: false,
        image_path: null,
      })
    }
    return ids
  }

  function create(body: Record<string, unknown>): Reply {
    const modules = body.modules
    const language = (body.item_language ?? 'es') as string
    const cover = body.cover ?? null
    if (
      !isChoice(body.chosen) ||
      (modules != null &&
        (!Array.isArray(modules) ||
          modules.length > 12 ||
          modules.some((key) => typeof key !== 'string'))) ||
      (cover !== null && !covers.includes(String(cover))) ||
      !['en', 'es'].includes(language)
    )
      return invalid
    const requestId = body.request_id == null ? null : String(body.request_id)
    if (requestId) {
      const prior = requests.get(requestId)
      if (prior)
        return prior.user === options.userId
          ? { data: prior.campaign }
          : { error: 'Request mismatch' }
    }
    created += 1
    const id = `20000000-0000-4000-8000-${String(3 + created).padStart(12, '0')}`
    options.addCampaign({
      id,
      name: String(body.campaign_name),
      description: String(body.campaign_description),
      created_at: '2026-10-27T00:00:00Z',
      role: 'dm',
      cover: cover === null ? null : String(cover),
      player_modules: modules ? [...new Set(modules as string[])].sort() : ['party'],
      party_level: null,
    })
    const started =
      modules != null || cover !== null || body.basic_items === true || requestId !== null
    if (started) {
      const brought = body.basic_items === true ? bringIn(id, language as 'en' | 'es') : []
      starts.set(id, {
        starter_item_ids: brought,
        starter_notice: brought.length > 0 ? 'open' : 'closed',
        prep_hidden: false,
        session_started: false,
      })
    }
    if (requestId) requests.set(requestId, { user: options.userId, campaign: id })
    return { data: id }
  }

  return {
    /** Serves the five RPCs; undefined for any other method. `archive` is the storeroom's set_items_archived. */
    handle(
      method: string,
      body: Record<string, unknown>,
      dm: boolean,
      archive: (body: Record<string, unknown>) => unknown,
    ): Reply | undefined {
      if (method === 'create_campaign_with_content') return create(body)
      if (method === 'count_basic_items') {
        if (!isChoice(body.chosen)) return invalid
        return {
          data: body.chosen.some((entry) => entry.category === 'items') ? basicItems.length : 0,
        }
      }
      if (
        method !== 'get_campaign_start' &&
        method !== 'update_campaign_start' &&
        method !== 'undo_starter_items'
      )
        return undefined
      if (!dm) return forbidden
      const id = String(body.target_campaign)
      if (method === 'get_campaign_start') return { data: view(id) }
      const start = starts.get(id)
      if (!start) return invalid
      if (method === 'update_campaign_start') {
        if (body.change === 'close_notice') {
          if (start.starter_notice === 'open') start.starter_notice = 'closed'
        } else if (body.change === 'hide_prep') start.prep_hidden = true
        else return invalid
        return { data: view(id) }
      }
      if (state.openOrders) return { error: 'Open orders' }
      const result =
        start.starter_item_ids.length === 0
          ? { changed: [], changed_count: 0, unchanged_count: 0, archived_listings: 0 }
          : archive({
              target_campaign: id,
              definition_ids: start.starter_item_ids,
              archived: true,
              request_id: body.request_id,
            })
      if (result instanceof Error) return { error: result.message }
      start.starter_notice = 'undone'
      return { data: result }
    },
    /** A chronicle session or a started encounter exists: the last line of "Prepara tu mesa". */
    startSession: (campaign: string) => {
      const start = starts.get(campaign)
      if (start) start.session_started = true
    },
    /** The server refuses Deshacer with Open orders. */
    setOpenOrders: (value: boolean) => {
      state.openOrders = value
    },
    /** The start record as get_campaign_start answers it, for assertions. */
    startOf: view,
  }
}
