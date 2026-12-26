import { describe, expect, it } from 'vitest'
import { newsFamily, newsKinds, newsSummarySchema, parseNewsPage, parseNewsRow } from './news'
import { campaignId, id, rawRow, row } from './test-rows'

describe('news rows', () => {
  it('parses a row of every kind and narrows its payload', () => {
    for (const kind of newsKinds) expect(parseNewsRow(rawRow(kind))?.kind).toBe(kind)
    const gold = parseNewsRow(rawRow('gold_changed'))
    expect(gold?.kind === 'gold_changed' && gold.payload.reason).toBe('Recompensa del alcalde')
  })

  it('drops unknown kinds and rows whose payload does not match, without throwing', () => {
    const page = parseNewsPage({
      rows: [
        rawRow('quest_revealed'),
        { ...rawRow('quest_revealed'), kind: 'dragon_arrived' },
        rawRow('level_available', { payload: { level: 'four' } }),
        rawRow('gold_changed', { payload: { delta: 'many' } }),
        'not a row',
      ],
      next_before: null,
    })
    expect(page.rows.map((row) => row.kind)).toEqual(['quest_revealed'])
    expect(page.dropped).toBe(4)
  })

  it('strips payload keys outside the whitelist of the kind', () => {
    const quest = parseNewsRow(rawRow('quest_changed', { payload: { dm_note: 'secret' } }))
    expect(quest?.payload).toEqual({})
  })

  it('fills optional fields and reads the next page cursor', () => {
    const page = parseNewsPage({
      rows: [
        {
          id: id(1),
          kind: 'level_available',
          module: 'party',
          payload: { level: 3 },
          created_at: '2026-12-14T10:00:00Z',
          updated_at: '2026-12-14T10:00:00Z',
          seen: true,
        },
      ],
      next_before: '2026-12-14T10:00:00+00:00',
    })
    expect(page.rows[0]).toMatchObject({
      character_id: null,
      actor_name: null,
      subject: null,
      session: null,
      card_pending: false,
      undone: false,
    })
    expect(page.nextBefore).toBe('2026-12-14T10:00:00+00:00')
    expect(parseNewsPage(null)).toEqual({ rows: [], nextBefore: null, dropped: 0 })
  })

  it('keeps only known modules in the summary', () => {
    expect(
      newsSummarySchema.parse({
        campaign_id: campaignId,
        unseen: 3,
        modules: ['quests', 'combat', 'inventory'],
        cards: 1,
        latest_at: null,
      }).modules,
    ).toEqual(['quests', 'inventory'])
    expect(() =>
      newsSummarySchema.parse({ campaign_id: campaignId, unseen: -1, modules: [], cards: 0 }),
    ).toThrow()
  })

  it('puts every kind in one tone family', () => {
    expect(newsFamily(row('item_received'))).toBe('loot')
    expect(newsFamily(row('gold_changed'))).toBe('gold')
    expect(newsFamily(row('gold_changed', { payload: { delta: -5, movement: 'charge' } }))).toBe(
      'no',
    )
    expect(newsFamily(row('proposal_decided'))).toBe('yes')
    expect(
      newsFamily(row('order_decided', { payload: { status: 'rejected', order_kind: 'purchase' } })),
    ).toBe('no')
    expect(newsFamily(row('quest_revealed'))).toBe('world')
    expect(
      parseNewsRow(rawRow('item_removed', { payload: { items: [], more_undone: 2 } })),
    ).not.toBeNull()
  })

  it('reads what the DM left in the stash, with what the card paints (RYT-265)', () => {
    const thing = {
      definition_id: id(722),
      name: 'Farol',
      translations: { en: { name: 'Lantern' } },
      icon: 'lantern',
      category: 'gear',
      basic_key: 'lantern',
      image_path: null,
    }
    const parse = (things: unknown) =>
      parseNewsRow(
        rawRow('stash_left', { subject: { title: 'Farol', picture_path: null, things } }),
      )
    expect(parse([thing])?.subject?.things).toEqual([thing])
    // What cannot be painted never hides the row.
    expect(parse([{ name: 3 }])?.subject?.things).toEqual([])
    // Only gold: the payload brings no items.
    const gold = parseNewsRow(
      rawRow('stash_left', { payload: { gold: { delta: 40, reason: null } } }),
    )
    expect(gold).toMatchObject({ away: false, payload: { items: [], gold: { delta: 40 } } })
  })
})
