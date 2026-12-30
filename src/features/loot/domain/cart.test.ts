import { describe, expect, it } from 'vitest'
import {
  addBatch,
  addUnits,
  allocationsOf,
  byPerson,
  canUndo,
  cartSchema,
  emptyCart,
  fitted,
  goldOf,
  inCart,
  isEmpty,
  mostUnits,
  nextRecipients,
  setGold,
  setUnits,
  shareOut,
  toStash,
  unitsOf,
  unsent,
  type World,
} from './cart'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [bruna, ilse, tomas] = [id(1), id(2), id(3)] as [string, string, string]
const potion = { item: id(11) }
const lamp = { pile: 'lamp' }
const people = [{ id: bruna }, { id: ilse }, { id: tomas }]
const world = (over: Partial<World> = {}): World => ({
  items: new Set([potion.item]),
  people: new Set([bruna, ilse, tomas]),
  piles: new Map([['lamp', 3]]),
  purse: 50,
  ...over,
})

describe('RYT-273 filling the cart', () => {
  it('gives one more to each destination that is marked, and joins the same thing', () => {
    let cart = addUnits(emptyCart, potion, [bruna, ilse])
    cart = addUnits(cart, potion, [ilse])
    cart = addUnits(cart, potion, [toStash], 6)
    expect(cart.lines.map(({ to, quantity }) => [to, quantity])).toEqual([
      [bruna, 1],
      [ilse, 2],
      [toStash, 6],
    ])
    expect([unitsOf(cart), inCart(cart, potion), inCart(cart, lamp)]).toEqual([9, 9, 0])
    expect(addUnits(cart, potion, [ilse], 5000).lines[1]!.quantity).toBe(mostUnits)
  })
  it('takes a line out at 0 and is empty again', () => {
    const cart = addUnits(emptyCart, potion, [bruna])
    expect(isEmpty(cart)).toBe(false)
    expect(isEmpty(setUnits(cart, potion, bruna, 0))).toBe(true)
  })
  it('is for the stash while no face is marked', () => {
    expect(nextRecipients([])).toEqual([toStash])
    expect(nextRecipients([ilse])).toEqual([ilse])
  })
  it('adds a saved batch to what is there, with its destinations', () => {
    const cart = addBatch(addUnits(emptyCart, potion, [ilse]), [
      { character_id: ilse, definition_id: potion.item, quantity: 2 },
      { stash: true, definition_id: potion.item, quantity: 1 },
    ])
    expect(cart.lines.map(({ to, quantity }) => [to, quantity])).toEqual([
      [ilse, 3],
      [toStash, 1],
    ])
  })
  it('comes back from the device as it was, and refuses what is not a cart', () => {
    const cart = setGold(addUnits(emptyCart, lamp, [ilse]), 'gold', { [toStash]: 2.5 })
    expect(cartSchema.parse(JSON.parse(JSON.stringify(cart)))).toEqual(cart)
    expect(
      cartSchema.safeParse({ ...cart, lines: [{ to: ilse, quantity: 0, thing: lamp }] }),
    ).toMatchObject({ success: false })
  })
})

describe('RYT-273 the gold', () => {
  it('shares whole gold out and leaves the rest to the stash, or in its purse', () => {
    expect(shareOut(125, [bruna, ilse, tomas], 'gold')).toEqual({
      [bruna]: 41,
      [ilse]: 41,
      [tomas]: 41,
      [toStash]: 2,
    })
    expect(shareOut(125, [bruna, ilse, tomas], 'purse')).not.toHaveProperty(toStash)
    expect(shareOut(2, [bruna, ilse, tomas], 'gold')).toEqual({ [toStash]: 2 })
    expect(shareOut(10.75, [bruna, ilse], 'gold')).toEqual({
      [bruna]: 5,
      [ilse]: 5,
      [toStash]: 0.75,
    })
    expect(shareOut(40, [], 'gold')).toEqual({ [toStash]: 40 })
    // The stash may take a part as one more, and the rest on top.
    expect(shareOut(11, [toStash, ilse], 'gold')).toEqual({ [toStash]: 6, [ilse]: 5 })
  })
  it('sends an amount each, new and of the stash, with its reason', () => {
    let cart = setGold(
      emptyCart,
      'gold',
      { [bruna]: 41, [ilse]: 30, [toStash]: 2, [tomas]: 0 },
      { reason: ' El faro ', pays: null },
    )
    cart = setGold(cart, 'purse', { [ilse]: 7 })
    expect(goldOf(cart)).toEqual({
      lines: [
        { character_id: bruna, amount: 41 },
        { character_id: ilse, amount: 30 },
      ],
      stash: 2,
      from_stash: [{ character_id: ilse, amount: 7 }],
      reason: 'El faro',
    })
    expect(goldOf(emptyCart)).toBeNull()
  })
  it('settles a promise as a reward, and forgets it without gold', () => {
    const pays = { questId: id(21), encounterId: null, promiseId: id(22) }
    const cart = setGold(emptyCart, 'gold', { [bruna]: 5 }, { reason: 'Deuda', pays })
    expect(goldOf(cart)).toMatchObject({ award: true, quest_id: id(21), promise_id: id(22) })
    expect(goldOf(cart)).not.toHaveProperty('encounter_id')
    expect(setGold(cart, 'gold', {})).toEqual(emptyCart)
  })
  it('knows what is written and not in the cart yet', () => {
    const writing = {
      among: [],
      total: null,
      base: {},
      amounts: { [bruna]: 5, [ilse]: null },
      reason: null,
      pays: null,
    }
    expect(unsent(undefined, {})).toBeNull()
    expect(unsent(writing, { [bruna]: 5 })).toBeNull()
    expect(unsent(writing, {})).toBe(5)
    // Only what is missing, not all that is written.
    expect(unsent(writing, { [bruna]: 4 })).toBe(1)
    // Less for somebody is a change, not an amount.
    expect(unsent(writing, { [bruna]: 5, [ilse]: 1 })).toBe(0)
    expect(unsent(writing, { [bruna]: 1, [ilse]: 1 })).toBe(0)
  })
  it('can be undone only when it is new gold alone', () => {
    const cart = setGold(emptyCart, 'gold', { [bruna]: 5 })
    expect(canUndo(cart)).toBe(true)
    expect(canUndo(addUnits(cart, potion, [ilse]))).toBe(false)
    expect(canUndo(setGold(cart, 'purse', { [ilse]: 1 }))).toBe(false)
    expect(canUndo(emptyCart)).toBe(false)
  })
})

describe('RYT-273 reading and delivering', () => {
  it('reads by person, the stash first, and keeps who is no longer there in sight', () => {
    let cart = addUnits(emptyCart, potion, [tomas, 'gone', toStash])
    cart = setGold(cart, 'gold', { [bruna]: 4 })
    expect(byPerson(cart, people).map((own) => [own.to, own.person !== null])).toEqual([
      [toStash, false],
      [bruna, true],
      [tomas, true],
      ['gone', false],
    ])
  })
  it('never counts a unit of the stash twice, whatever the lots', () => {
    let cart = setUnits(emptyCart, lamp, bruna, 2)
    cart = setUnits(cart, lamp, ilse, 3)
    cart = addUnits(cart, potion, [toStash])
    const lots = [
      { lot_id: id(31), quantity: 3 },
      { lot_id: id(32), quantity: 9 },
    ]
    expect(
      allocationsOf(
        cart,
        () => 7,
        () => lots,
      ),
    ).toEqual([
      { character_id: bruna, lot_id: id(31), quantity: 2 },
      { character_id: ilse, lot_id: id(31), quantity: 1 },
      { character_id: ilse, lot_id: id(32), quantity: 2 },
      { stash: true, definition_id: potion.item, quantity: 1, revision: 7 },
    ])
    expect(lots[0]!.quantity).toBe(3)
  })
  it('keeps what is still possible, and is the same cart when all of it is', () => {
    let cart = setUnits(emptyCart, lamp, bruna, 2)
    cart = setUnits(cart, lamp, ilse, 1)
    cart = setGold(cart, 'purse', { [ilse]: 50 })
    expect(fitted(cart, world())).toBe(cart)
    const less = fitted(cart, world({ piles: new Map([['lamp', 2]]), purse: 10 }))
    expect(less.lines.map(({ to, quantity }) => [to, quantity])).toEqual([[bruna, 2]])
    expect(less.purse).toEqual({})
    // The purse reaches whom it can, in their order.
    const coins = setGold(emptyCart, 'purse', { [bruna]: 30, [ilse]: 30, [tomas]: 15 })
    expect(fitted(coins, world()).purse).toEqual({ [bruna]: 30, [tomas]: 15 })
    const fewer = fitted(addUnits(cart, potion, [tomas]), {
      ...world(),
      items: new Set(),
      people: new Set([bruna]),
    })
    expect(fewer.lines.map(({ to }) => to)).toEqual([bruna])
    expect(fewer.purse).toEqual({})
  })
})
