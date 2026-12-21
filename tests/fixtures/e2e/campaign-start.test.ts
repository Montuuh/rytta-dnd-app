import { describe, expect, it } from 'vitest'
import { campaignStartMock, type CreatedCampaign } from '../../e2e/fixtures/campaign-start.ts'

// RYT-246: the fixture follows create_campaign_with_content and the three start RPCs.
const chosen = [{ pack: '80000000-0000-4000-8000-000000000001', category: 'items' }]
const make = () => {
  const campaigns: CreatedCampaign[] = []
  const definitions: (Record<string, unknown> & { id: string })[] = []
  const mock = campaignStartMock({
    definitions,
    userId: 'dm',
    addCampaign: (campaign) => campaigns.push(campaign),
  })
  const archive = (body: Record<string, unknown>) => {
    const ids = body.definition_ids as string[]
    for (const row of definitions) if (ids.includes(row.id)) row.archived = true
    return { changed: ids, changed_count: ids.length, unchanged_count: 0, archived_listings: 0 }
  }
  const call = (method: string, body: Record<string, unknown>, dm = true) =>
    mock.handle(method, body, dm, archive)
  const create = (extra: Record<string, unknown> = {}) =>
    call('create_campaign_with_content', {
      campaign_name: 'Torre',
      campaign_description: '',
      chosen,
      ...extra,
    })
  return { campaigns, definitions, mock, call, create }
}

describe('RYT-246 campaign start fixture', () => {
  it('creates the old way when none of the new arguments is sent', () => {
    const { campaigns, call, create, definitions } = make()
    expect(create()).toEqual({ data: '20000000-0000-4000-8000-000000000004' })
    expect(campaigns[0]).toMatchObject({ player_modules: ['party'], cover: null })
    expect(definitions).toHaveLength(0)
    expect(call('get_campaign_start', { target_campaign: campaigns[0]!.id })).toEqual({
      data: null,
    })
  })

  it('honours modules, cover and the basic set, and records the start', () => {
    const { campaigns, call, create, definitions } = make()
    create({
      modules: ['combat', 'party', 'party'],
      cover: 'frost',
      basic_items: true,
      item_language: 'en',
    })
    expect(campaigns[0]).toMatchObject({ player_modules: ['combat', 'party'], cover: 'frost' })
    expect(definitions).toHaveLength(200)
    expect(definitions[0]).toMatchObject({ origin: 'srd', archived: false })
    expect(call('get_campaign_start', { target_campaign: campaigns[0]!.id })).toEqual({
      data: {
        starter_count: 200,
        starter_live: 200,
        starter_notice: 'open',
        prep_hidden: false,
        storeroom_live: 200,
        session_started: false,
      },
    })
  })

  it('replays a request id and refuses invalid input', () => {
    const { campaigns, create } = make()
    const first = create({ request_id: 'r1', basic_items: false })
    expect(create({ request_id: 'r1' })).toEqual(first)
    expect(campaigns).toHaveLength(1)
    expect(create({ cover: 'moon' })).toEqual({ error: 'Invalid request' })
    expect(create({ modules: Array.from({ length: 13 }, (_, at) => `m${at}`) })).toEqual({
      error: 'Invalid request',
    })
  })

  it('counts the basic set only when an item pack is chosen', () => {
    const { call } = make()
    expect(call('count_basic_items', { chosen })).toEqual({ data: 200 })
    expect(call('count_basic_items', { chosen: [{ pack: 'p', category: 'rules' }] })).toEqual({
      data: 0,
    })
  })

  it('hides the card, closes the notice and undoes by archiving the recorded items', () => {
    const { campaigns, call, create, definitions } = make()
    create({ basic_items: true })
    const target = campaigns[0]!.id
    call('update_campaign_start', { target_campaign: target, change: 'hide_prep' })
    expect(
      call('update_campaign_start', { target_campaign: target, change: 'close_notice' }),
    ).toMatchObject({
      data: { prep_hidden: true, starter_notice: 'closed' },
    })
    expect(call('undo_starter_items', { target_campaign: target, request_id: 'u1' })).toMatchObject(
      {
        data: { changed_count: 200 },
      },
    )
    expect(definitions.every((row) => row.archived)).toBe(true)
    expect(call('get_campaign_start', { target_campaign: target })).toMatchObject({
      data: { starter_notice: 'undone', starter_live: 0, storeroom_live: 0 },
    })
  })

  it('refuses a Player, a campaign without a record and open orders', () => {
    const { campaigns, call, create, mock } = make()
    create({ basic_items: true })
    const target = campaigns[0]!.id
    expect(call('get_campaign_start', { target_campaign: target }, false)).toMatchObject({
      error: 'Forbidden',
    })
    expect(call('undo_starter_items', { target_campaign: 'other', request_id: 'u' })).toEqual({
      error: 'Invalid request',
    })
    mock.setOpenOrders(true)
    expect(call('undo_starter_items', { target_campaign: target, request_id: 'u' })).toEqual({
      error: 'Open orders',
    })
  })

  it('marks the first session', () => {
    const { campaigns, create, mock } = make()
    create({ modules: ['party'] })
    mock.startSession(campaigns[0]!.id)
    expect(mock.startOf(campaigns[0]!.id)?.session_started).toBe(true)
  })
})
