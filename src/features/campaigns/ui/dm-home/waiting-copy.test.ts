import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import type { DmHomeOrder, WaitingRow } from '../../domain/dm-home'
import { accepted, decisionOf, drawnRows, waitingCopy, type WaitingHrefs } from './waiting-copy'

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}${JSON.stringify(values)}` : key) as unknown as TFunction
const hrefs: WaitingHrefs = {
  shops: '/shops',
  items: '/items',
  invitations: '/sent',
  treasury: '/treasury',
  below: '/party',
  members: '/members',
}
const now = Date.parse('2026-12-21T12:00:00Z')
const order = (over: Partial<DmHomeOrder> = {}): DmHomeOrder => ({
  id: '5d000000-0000-4000-8000-000000000001',
  created_at: '2026-12-21T11:58:00Z',
  kind: 'purchase',
  shop_id: '5e000000-0000-4000-8000-000000000001',
  character_id: null,
  character_name: 'Tomás',
  shop_name: 'La Lonja',
  total: 100,
  line_count: 1,
  first_item: 'Healing potion',
  first_item_translations: { es: { name: 'Poción de curación' } },
  offered: false,
  ...over,
})

describe('waitingCopy', () => {
  it('a join is settled in place, with its age and the refused name in the cross', () => {
    const row: WaitingRow = {
      key: 'join:1',
      kind: 'join',
      settle: 'place',
      id: '1',
      name: 'Oriol',
      at: '2026-12-21T11:58:00Z',
    }
    const copy = waitingCopy(row, t, 'es', hrefs, now)
    expect(copy.href).toBeUndefined()
    expect(copy.settle?.refuse).toBe('centre.waiting.refuseJoin{"name":"Oriol"}')
    expect(copy.meta).toMatch(/^centre.waiting.joinMeta/)
    expect(copy.settle?.done(true).title).toBe('centre.waiting.joinDone{"name":"Oriol"}')
    expect(copy.settle?.done(false).title).toBe('centre.waiting.joinRefused{"name":"Oriol"}')
  })

  it('a rest shows who asked and the votes (R3)', () => {
    const row: WaitingRow = {
      key: 'rest:1',
      kind: 'rest',
      settle: 'place',
      id: '1',
      restKind: 'long',
      requester: 'Bruna',
      yes: 2,
      voters: 4,
      at: '2026-12-21T11:58:00Z',
    }
    const copy = waitingCopy(row, t, 'es', hrefs, now)
    expect(copy.title).toBe('centre.waiting.restLong')
    expect(copy.meta).toBe(
      'centre.waiting.restBy{"name":"Bruna"} · centre.waiting.votes{"yes":2,"total":4}',
    )
  })

  it('an order names the item in the reader language and counts the other lines', () => {
    const one = waitingCopy(
      { key: 'order:1', kind: 'order', settle: 'place', order: order() },
      t,
      'es',
      hrefs,
      now,
    )
    expect(one.title).toBe('centre.waiting.order{"character":"Tomás","item":"Poción de curación"}')
    const more = waitingCopy(
      { key: 'order:1', kind: 'order', settle: 'place', order: order({ line_count: 3 }) },
      t,
      'en',
      hrefs,
      now,
    )
    expect(more.title).toBe(
      'centre.waiting.orderMore{"character":"Tomás","item":"Healing potion","count":2}',
    )
  })

  it('an offered price is a link to the ledger, never settled in place (R7)', () => {
    const copy = waitingCopy(
      { key: 'order:1', kind: 'offer', settle: 'link', order: order({ offered: true }) },
      t,
      'es',
      hrefs,
      now,
    )
    expect(copy.settle).toBeUndefined()
    expect(copy.href).toBe('/shops')
  })

  it('count rows link where they are handled', () => {
    const row = (kind: 'proposals' | 'invitations' | 'below'): WaitingRow => ({
      key: kind,
      kind,
      settle: 'link',
      count: 2,
    })
    expect(waitingCopy(row('proposals'), t, 'es', hrefs, now).href).toBe('/items')
    expect(waitingCopy(row('invitations'), t, 'es', hrefs, now).href).toBe('/sent')
    expect(waitingCopy(row('below'), t, 'es', hrefs, now).href).toBe('/party')
  })
})

describe('decisions', () => {
  it('maps a row and an answer to the held decision, and back', () => {
    const join: WaitingRow = {
      key: 'join:1',
      kind: 'join',
      settle: 'place',
      id: '1',
      name: 'A',
      at: '',
    }
    expect(decisionOf(join, true)).toEqual({ kind: 'join', accept: true })
    expect(accepted({ kind: 'rest', grant: false })).toBe(false)
    expect(
      decisionOf({ key: 'proposals', kind: 'proposals', settle: 'link', count: 1 }, true),
    ).toBe(null)
  })

  it('a decision on its way or through leaves; held and failed ones stay; gone ones leave', () => {
    const rows: WaitingRow[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      key: `join:${id}`,
      kind: 'join',
      settle: 'place',
      id,
      name: id,
      at: '',
    }))
    const decision = { kind: 'join', accept: true } as const
    const drawn = drawnRows(rows, {
      'join:a': { phase: 'done', decision },
      'join:b': { phase: 'held', decision, until: 0 },
      'join:c': { phase: 'failed', decision, reason: 'offline' },
      'join:d': { phase: 'sending', decision },
      'join:e': { phase: 'failed', decision, reason: 'gone' },
    })
    expect(drawn.map((row) => row.key)).toEqual(['join:b', 'join:c'])
  })
})
