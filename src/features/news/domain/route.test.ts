import { describe, expect, it } from 'vitest'
import { newsKinds } from './news'
import { moduleOfPath, newsRoute, newsServedOn } from './route'
import { campaignId, characterId, id, row } from './test-rows'

const base = `/campaign/${campaignId}`

describe('where a row leads', () => {
  it('opens the item stack in the character inventory while it exists', () => {
    expect(newsRoute(campaignId, row('item_received', { subject_id: id(701) }))).toBe(
      `${base}/inventory?character=${characterId}&item=${id(701)}`,
    )
    expect(newsRoute(campaignId, row('item_removed', { subject_id: null }))).toBe(
      `${base}/inventory?character=${characterId}`,
    )
  })

  it('leads every kind to its module', () => {
    const expected: Record<string, string> = {
      gold_changed: `${base}/inventory?character=${characterId}`,
      kit_undone: `${base}/inventory?character=${characterId}`,
      proposal_decided: `${base}/inventory?character=${characterId}`,
      order_decided: `${base}/shops?tab=orders`,
      shop_opened: `${base}/shops?shop=${id(400)}`,
      quest_revealed: `${base}/quests?quest=${id(400)}`,
      quest_changed: `${base}/quests?quest=${id(400)}`,
      trade_invited: `${base}/party`,
      trade_ended: `${base}/party`,
      rest_resolved: `${base}/party`,
      level_available: `${base}/party/${characterId}`,
      stash_left: `${base}/inventory?view=stash`,
    }
    for (const kind of newsKinds)
      if (expected[kind]) expect(newsRoute(campaignId, row(kind))).toBe(expected[kind])
  })

  it('opens the person or the chapter the row names, or the chronicle once it is hidden', () => {
    const person = row('chronicle_revealed', { subject_id: id(500) })
    expect(newsRoute(campaignId, person)).toBe(`${base}/chronicles/cast?person=${id(500)}`)
    const chapter = row('chronicle_revealed', {
      subject_id: id(9),
      payload: { subjects: [{ type: 'chapter', id: id(9) }] },
    })
    expect(newsRoute(campaignId, chapter)).toBe(`${base}/chronicles/book?c=${id(9)}`)
    expect(newsRoute(campaignId, row('chronicle_revealed', { subject_id: null }))).toBe(
      `${base}/chronicles`,
    )
  })

  it('opens the module when the subject was hidden again', () => {
    expect(newsRoute(campaignId, row('shop_opened', { subject_id: null }))).toBe(`${base}/shops`)
    expect(newsRoute(campaignId, row('quest_changed', { subject_id: null }))).toBe(`${base}/quests`)
    expect(newsRoute(campaignId, row('level_available', { character_id: null }))).toBe(
      `${base}/party`,
    )
  })

  it('names the module of a campaign screen', () => {
    expect(moduleOfPath(`${base}/inventory`)).toBe('inventory')
    expect(moduleOfPath(`${base}/chronicles/cast`)).toBe('chronicles')
    expect(moduleOfPath(`${base}/party/${characterId}`)).toBe('party')
    expect(moduleOfPath(`${base}/combat`)).toBeNull()
    expect(moduleOfPath('/')).toBeNull()
  })

  it('serves news everywhere in a campaign but the table display of a fight', () => {
    expect(newsServedOn(`${base}/party`)).toBe(true)
    expect(newsServedOn(`${base}/combat/${characterId}`)).toBe(true)
    expect(newsServedOn(`${base}/combat/${characterId}/table`)).toBe(false)
  })
})
