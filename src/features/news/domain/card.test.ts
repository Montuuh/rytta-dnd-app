import { describe, expect, it } from 'vitest'
import { liveCardIds, lootCardWanted, pickLootCard, type CardMoment } from './card'
import { deliveryLeft, emptySummary, type NewsRow } from './news'
import { campaignId, id, row } from './test-rows'

const start = Date.parse('2026-12-15T10:00:00Z')
const before = (hour: number) => `2026-12-15T0${hour}:00:00Z`
const entered: CardMoment = { startedAt: start, since: before(9), live: new Set() }
const mineOf = (rows: readonly NewsRow[], moment = entered) => {
  const card = pickLootCard(rows, moment)
  return card?.kind === 'mine' ? card : null
}
const items = (n: number) =>
  Array.from({ length: n }, (_, at) => ({
    event_id: id(100 + at),
    name: `Objeto ${at}`,
    quantity: 1,
  }))

describe('the one-time loot card', () => {
  it('is looked for only by an online Player outside combat with cards waiting', () => {
    const summary = { ...emptySummary(campaignId), cards: 1 }
    const player = { player: true, combatLive: false, online: true }
    expect(lootCardWanted(summary, player)).toBe(true)
    expect(lootCardWanted(summary, { ...player, combatLive: true })).toBe(false)
    expect(lootCardWanted(summary, { ...player, player: false })).toBe(false)
    expect(lootCardWanted(summary, { ...player, online: false })).toBe(false)
    expect(lootCardWanted(emptySummary(campaignId), player)).toBe(false)
    expect(lootCardWanted(undefined, player)).toBe(false)
  })

  it('shows the newest loot from before the app started, counting the rest', () => {
    const older = row('item_received', {
      created_at: before(7),
      payload: { items: items(2), more: 1 },
    })
    const newest = row('item_received', { created_at: before(9), payload: { items: items(2) } })
    const card = mineOf([older, newest])
    expect(card?.row.id).toBe(newest.id)
    expect(card?.more).toBe(1 + 3)
    expect(card?.ids).toEqual([newest.id, older.id])
  })

  it('ignores loot that arrived after the start, undone, already shown or other kinds', () => {
    expect(
      pickLootCard(
        [
          row('item_received', { created_at: '2026-12-15T11:00:00Z' }),
          row('item_received', { created_at: before(8), undone: true }),
          row('item_received', { created_at: before(8), card_pending: false }),
          row('item_received', { created_at: before(8), payload: { items: [] } }),
          row('gold_changed', { created_at: before(8) }),
        ],
        entered,
      ),
    ).toBeNull()
  })

  it('stands for at most 20 rows', () => {
    const many = Array.from({ length: 25 }, () => row('item_received', { created_at: before(8) }))
    expect(pickLootCard(many, entered)?.ids).toHaveLength(20)
  })

  it('leads with what still stands of a delivery undone in part', () => {
    const loot = row('item_received', {
      created_at: before(8),
      payload: {
        items: [
          { event_id: id(1), name: 'Quitada', quantity: 1, undone: true },
          { event_id: id(2), name: 'Cuerda', quantity: 1 },
        ],
        more: 2,
        more_undone: 2,
      },
    })
    const card = mineOf([loot])
    expect(card?.more).toBe(0)
    const gone = row('item_received', {
      created_at: before(8),
      payload: { items: [{ event_id: id(3), name: 'X', quantity: 1, undone: true }] },
    })
    expect(pickLootCard([gone], entered)).toBeNull()
  })
})

describe('RYT-265 what the DM leaves in the stash', () => {
  const at = (minute: number) => `2026-12-15T11:${String(minute).padStart(2, '0')}:00Z`
  const batch = (minute: number) => ({ created_at: at(minute), updated_at: at(minute) })

  it('is one card per batch, with the first thing, the rest and the gold', () => {
    const left = row('stash_left', { created_at: before(8), updated_at: before(8) })
    const card = pickLootCard([left], entered)
    expect(card).toMatchObject({
      kind: 'stash',
      ids: [left.id],
      gold: null,
      stash: {
        things: [
          { name: 'Farol', quantity: 1 },
          { name: 'Poción', quantity: 3 },
        ],
        gold: 120,
        more: 0,
      },
    })
  })

  it('counts gold alone as something left', () => {
    const left = row('stash_left', {
      ...{ created_at: before(8), updated_at: before(8) },
      payload: { gold: { delta: 40, reason: null } },
    })
    expect(pickLootCard([left], entered)).toMatchObject({ kind: 'stash', stash: { gold: 40 } })
    const nothing = { ...left, payload: { ...left.payload, gold: null } } as NewsRow
    expect(pickLootCard([nothing], entered)).toBeNull()
  })

  it('takes the things of the same batch for this person first, and all of it is one card', () => {
    const left = row('stash_left', batch(5))
    const mine = row('item_received', batch(5))
    const rows = [left, mine]
    const live = new Set(liveCardIds(rows, at(0)))
    expect(live).toEqual(new Set([left.id, mine.id]))
    const card = pickLootCard(rows, { ...entered, live })
    expect(card).toMatchObject({ kind: 'mine', row: { id: mine.id }, stash: { gold: 120 } })
    expect(card?.ids).toEqual([mine.id, left.id])
  })

  it('says the gold the same batch gave this person, and only that one', () => {
    const left = row('stash_left', batch(5))
    const payload = { delta: 50, movement: 'loot' }
    const share = row('gold_changed', { ...batch(5), payload })
    const other = row('gold_changed', { ...batch(4), payload })
    const rows = [left, share, other]
    const live = new Set(liveCardIds(rows, at(0)))
    expect(live).toEqual(new Set([left.id, share.id]))
    expect(pickLootCard(rows, { ...entered, live })).toMatchObject({
      gold: { delta: 50 },
      ids: [left.id, share.id],
    })
  })

  it('asks for a card as it arrives; a gift alone keeps the notice', () => {
    const gift = row('item_received', batch(3))
    const left = row('stash_left', batch(5))
    expect(liveCardIds([gift, left], at(0))).toEqual([left.id])
    expect(liveCardIds([gift, left], at(5))).toEqual([])
    expect(liveCardIds([{ ...left, seen: true }], at(0))).toEqual([])
    // Not chosen when it came: a notice told it, or the tray showed it.
    expect(pickLootCard([gift, left], entered)).toBeNull()
  })

  it('gives what waited for somebody away its card on the return, also with the app open', () => {
    const given = row('item_received', {
      created_at: before(8),
      updated_at: at(30),
      away: true,
    })
    const live = new Set(liveCardIds([given], at(0)))
    expect(live).toEqual(new Set([given.id]))
    expect(pickLootCard([given], entered)).toBeNull()
    expect(mineOf([given], { ...entered, live })?.row.away).toBe(true)
    // The app was closed at the return: it is there on entering.
    expect(mineOf([given], { ...entered, since: at(30) })?.row.id).toBe(given.id)
    // What came back is newer than a gift made after it was given.
    const later = row('item_received', { created_at: before(9), updated_at: before(9) })
    expect(mineOf([later, given], { ...entered, live })?.row.id).toBe(given.id)
  })
})

describe('RYT-265 a card marks as shown only what it says', () => {
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)
  /** Everything the rows the card marks hold, against everything the card says. */
  const expectSaid = (rows: readonly NewsRow[]) => {
    const card = pickLootCard(rows, { ...entered, live: new Set(rows.map((entry) => entry.id)) })
    if (!card) return null
    const marked = rows.filter((entry) => card.ids.includes(entry.id))
    const things = (kind: 'item_received' | 'stash_left') =>
      sum(
        marked.map((entry) => {
          if (entry.kind !== kind) return 0
          const left = deliveryLeft(entry as Extract<NewsRow, { kind: typeof kind }>)
          return left.items.length + left.unlisted
        }),
      )
    const gold = (kind: 'item_received' | 'stash_left') =>
      sum(
        marked.map((entry) =>
          entry.kind === kind
            ? (deliveryLeft(entry as Extract<NewsRow, { kind: typeof kind }>).gold?.delta ?? 0)
            : 0,
        ),
      )
    const shares = sum(
      marked.map((entry) => (entry.kind === 'gold_changed' ? entry.payload.delta : 0)),
    )
    expect(card.ids.length).toBeLessThanOrEqual(20)
    expect(new Set(card.ids).size).toBe(card.ids.length)
    expect(marked).toHaveLength(card.ids.length)
    expect(card.kind === 'mine' ? 1 + card.more : 0).toBe(things('item_received'))
    expect(card.gold?.delta ?? 0).toBe(gold('item_received') + shares)
    expect((card.stash?.things.length ?? 0) + (card.stash?.more ?? 0)).toBe(things('stash_left'))
    expect(card.stash?.gold ?? 0).toBe(gold('stash_left'))
    return card
  }

  const minute = (n: number) => `2026-12-15T11:${String(n).padStart(2, '0')}:00Z`
  const batch = (n: number) => ({ created_at: minute(n), updated_at: minute(n) })
  const share = (n: number, delta: number) =>
    row('gold_changed', { ...batch(n), payload: { delta, movement: 'loot', reason: null } })

  it('says the gold of a later batch beside an item that was waiting', () => {
    const rows = [row('item_received', batch(1)), row('stash_left', batch(5)), share(5, 50)]
    const card = expectSaid(rows)
    expect(card).toMatchObject({ kind: 'mine', gold: { delta: 50 } })
    expect(card?.ids).toHaveLength(3)
  })

  it('holds for every mix of what can come in three batches', () => {
    const own = (n: number, gold: number | null) =>
      row('item_received', {
        ...batch(n),
        payload: { items: items(2), more: 1, gold: gold ? { delta: gold, reason: 'Ogro' } : null },
      })
    const partly = (n: number) =>
      row('item_received', {
        ...batch(n),
        payload: {
          items: items(2).map((item, at) => ({ ...item, undone: at === 0 })),
          gold: { delta: 7, reason: null, undone: true },
        },
      })
    const left = (n: number, payload = {}) => row('stash_left', { ...batch(n), ...payload })
    const onlyGold = (n: number) => left(n, { payload: { gold: { delta: 40, reason: null } } })
    const batches: ((n: number) => NewsRow[])[] = [
      () => [],
      (n) => [own(n, null)],
      (n) => [own(n, 30)],
      (n) => [partly(n)],
      (n) => [left(n)],
      (n) => [left(n), own(n, 20)],
      (n) => [left(n), share(n, 50)],
      (n) => [onlyGold(n), share(n, 5)],
      (n) => [share(n, 9)],
      (n) => [row('item_received', { ...batch(n), away: true })],
    ]
    for (const a of batches)
      for (const b of batches) for (const c of batches) expectSaid([...a(1), ...b(2), ...c(3)])
  })

  it('leaves what does not fit in one card for the next, each share with its batch', () => {
    let rows: NewsRow[] = Array.from({ length: 13 }, (_, n) => [
      row('stash_left', batch(n)),
      share(n, n + 1),
    ]).flat()
    let told = 0
    for (let cards = 0; rows.length > 0 && cards < 5; cards += 1) {
      const card = expectSaid(rows)!
      told += card.gold?.delta ?? 0
      rows = rows.filter((entry) => !card.ids.includes(entry.id))
    }
    expect(rows).toEqual([])
    expect(told).toBe((13 * 14) / 2)
    expectSaid(Array.from({ length: 25 }, (_, n) => row('item_received', batch(n))))
  })
})
