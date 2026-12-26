import { describe, expect, it } from 'vitest'
import type { ItemDefinition } from '@/features/inventory'
import { es } from '@/shared/i18n/es'
import { joinMoves, moveText, moveWhen } from './moves'
import { stashError, stashSchema, type Stash, type StashLot, type StashMove } from './stash'
import { asPlayer, groupLots, nextKey, pickLots, recentBy, sharePlan } from './things'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const definition = (n: number, name: string): ItemDefinition => ({
  id: id(n),
  campaign_id: id(900),
  name,
  category: 'gear',
  icon: 'package',
  rarity: 'common',
  weight_tenths: 0,
  value_gp: 5,
  description: '',
  translations: null,
  slot_kind: 'none',
  properties: {},
  origin: 'dm',
  archived: false,
  created_by: null,
  revision: 0,
})
const rope = definition(1, 'Cuerda')
const torch = definition(2, 'Antorcha')
let serial = 100
const lot = (of: ItemDefinition, quantity: number, extra: Partial<StashLot> = {}): StashLot => ({
  id: id((serial += 1)),
  quantity,
  source: 'dm',
  custom_name: null,
  image_path: null,
  notes: '',
  created_at: '2026-12-23T20:00:00Z',
  definition: of,
  ...extra,
})
const ilse = { character_id: id(11), name: 'Ilse', me: false }
const move = (extra: Partial<StashMove> = {}): StashMove => ({
  group_id: id(500),
  kind: 'took',
  at: '2026-12-23T20:40:00Z',
  who: ilse,
  by_dm: false,
  item: {
    definition_id: rope.id,
    name: 'Cuerda',
    translations: null,
    icon: 'package',
    category: 'gear',
    basic_key: 'rope',
    image_path: null,
    custom_name: null,
  },
  quantity: 2,
  gold: null,
  people: null,
  returnable: 0,
  ...extra,
})
const now = Date.parse('2026-12-23T20:45:00Z')

describe('the things on the table', () => {
  it('reads as one what nobody can tell apart, whatever its source', () => {
    const [thing, ...rest] = groupLots([lot(rope, 2), lot(rope, 3, { source: 'player' })], 'es')
    expect(rest).toEqual([])
    expect(thing).toMatchObject({ quantity: 5 })
  })
  it.each([
    ['name', { custom_name: 'La de Bruna' }],
    ['picture', { image_path: 'pre/x.webp' }],
    ['note', { notes: 'Está gastada' }],
  ])('keeps apart a copy with its own %s', (_what, extra) => {
    const things = groupLots([lot(rope, 1), lot(rope, 1, extra)], 'es')
    expect(things.map((thing) => thing.quantity)).toEqual([1, 1])
  })
  it('lays the newest first, and a pile that grows does not move', () => {
    const old = lot(rope, 1, { created_at: '2026-12-01T20:00:00Z' })
    const recent = lot(torch, 1, { created_at: '2026-12-20T20:00:00Z' })
    const more = lot(rope, 4, { source: 'shop', created_at: '2026-12-23T20:00:00Z' })
    expect(groupLots([more, recent, old], 'es').map((thing) => thing.definition.name)).toEqual([
      'Antorcha',
      'Cuerda',
    ])
  })
  it('takes first what the DM gave and what was bought', () => {
    const lots = [
      lot(rope, 2, { source: 'player' }),
      lot(rope, 1, { source: 'shop' }),
      lot(rope, 1),
    ]
    const [thing] = groupLots(lots, 'es')
    expect(pickLots(thing!, 3)).toEqual([
      { lot_id: lots[2]!.id, quantity: 1 },
      { lot_id: lots[1]!.id, quantity: 1 },
      { lot_id: lots[0]!.id, quantity: 1 },
    ])
    expect(pickLots(thing!, 1)).toEqual([{ lot_id: lots[2]!.id, quantity: 1 }])
  })
  it('gives the focus to the next thing still there, else the one before', () => {
    expect(nextKey(['a', 'b', 'c'], ['a', 'b', 'c'], 'b')).toBe('b')
    expect(nextKey(['a', 'b', 'c'], ['a', 'c'], 'b')).toBe('c')
    expect(nextKey(['a', 'b', 'c'], ['a', 'b'], 'c')).toBe('b')
    expect(nextKey(['a'], [], 'a')).toBeNull()
  })
})

describe('who took from a thing a moment ago', () => {
  const [thing] = groupLots([lot(rope, 3)], 'es')
  it('says the last person, for ten minutes', () => {
    expect(recentBy([move()], thing!, now)?.who?.name).toBe('Ilse')
    expect(recentBy([move()], thing!, now + 6 * 60_000)).toBeNull()
  })
  it('counts the units of both sources of one taking', () => {
    const rows = [move({ quantity: 1 }), move({ quantity: 2 })]
    expect(recentBy(rows, thing!, now)?.quantity).toBe(3)
  })
  it('never says the reader, another thing or another name of it', () => {
    expect(recentBy([move({ who: { ...ilse, me: true } })], thing!, now)).toBeNull()
    const other = { ...move().item!, custom_name: 'La de Bruna' }
    expect(recentBy([move({ item: other })], thing!, now)).toBeNull()
    expect(recentBy([move({ kind: 'left' })], thing!, now)).toBeNull()
  })
})

describe('sharing the gold', () => {
  it.each([
    [146, 3, { each: 48, rest: 2 }],
    [10.55, 2, { each: 5, rest: 0.55 }],
    [3, 3, { each: 1, rest: 0 }],
    [2, 3, null],
    [146, 0, null],
  ])('%d between %d', (gold, people, plan) => {
    expect(sharePlan(gold, people)).toEqual(plan)
  })
})

describe('the sentence of a movement', () => {
  const names = { dm: 'El DM', someone: 'Alguien', item: 'Cuerda ×2' }
  const say = (entry: StashMove) => {
    const { key, values } = moveText(entry, names)
    return es[key].replace(/{{(\w+)}}/g, (_, name: keyof typeof values) => String(values[name]))
  }
  const me = { ...ilse, me: true }
  it.each<[string, Partial<StashMove>]>([
    ['Ilse cogió Cuerda ×2', {}],
    ['Cogiste Cuerda ×2', { who: me }],
    ['Olga le dio Cuerda ×2 a Ilse', { by_dm: 'Olga' }],
    ['Olga te dio Cuerda ×2', { by_dm: 'Olga', who: me }],
    ['El DM dio Cuerda ×2', { by_dm: null, who: null }],
    ['Alguien cogió Cuerda ×2', { who: null }],
    ['Ilse dejó Cuerda ×2', { kind: 'left' }],
    ['Olga pasó aquí Cuerda ×2, de Ilse', { kind: 'left', by_dm: 'Olga' }],
    ['Olga dejó Cuerda ×2', { kind: 'left', by_dm: 'Olga', who: null }],
    ['Devolviste Cuerda ×2', { kind: 'returned', who: me }],
    ['Olga dejó Cuerda ×2', { kind: 'loot', by_dm: 'Olga', who: null }],
    ['Olga quitó Cuerda ×2', { kind: 'removed', by_dm: 'Olga', who: null }],
    ['Olga metió oro', { kind: 'gold_in', by_dm: 'Olga', who: null, item: null }],
    ['Sacaste oro', { kind: 'gold_out', who: me, item: null }],
    ['Ilse repartió entre 3', { kind: 'shared', people: 3, item: null }],
    ['Vendiste Cuerda ×2', { kind: 'sold', who: me }],
    ['Se deshizo la venta de Ilse', { kind: 'sold_back', item: null }],
  ])('%s', (text, extra) => expect(say(move(extra))).toBe(text))
  it('joins the rows of one request about one thing', () => {
    const rows = joinMoves([
      move({ quantity: 1, returnable: 1 }),
      move({ quantity: 2, returnable: 1 }),
      move({ group_id: id(501) }),
    ])
    expect(rows.map((row) => [row.quantity, row.returnable])).toEqual([
      [3, 2],
      [2, 0],
    ])
  })
  it('says today, yesterday or the day', () => {
    const at = new Date(2026, 11, 23, 21, 40)
    const later = (days: number) => new Date(2026, 11, 23 + days, 22, 0).getTime()
    expect(moveWhen(at.toISOString(), later(0), 'es')).toMatchObject({
      key: 'stash.when.today',
      values: { time: '21:40' },
    })
    expect(moveWhen(at.toISOString(), later(1), 'es').key).toBe('stash.when.yesterday')
    expect(moveWhen(at.toISOString(), later(2), 'es')).toMatchObject({
      key: 'stash.when.day',
      values: { date: '23 dic' },
    })
  })
})

const stash = (extra: Partial<Stash> = {}): Stash => ({
  revision: 1,
  gold: 146,
  dm: true,
  me: null,
  people: [
    {
      character_id: id(11),
      name: 'Ilse',
      class_key: 'wizard',
      here: true,
      me: false,
      user_id: id(21),
    },
    {
      character_id: id(12),
      name: 'Sael',
      class_key: null,
      here: false,
      me: false,
      user_id: id(22),
    },
    {
      character_id: id(13),
      name: 'Guía',
      class_key: null,
      here: false,
      me: false,
      user_id: null,
    },
  ],
  lots: [lot(rope, 1)],
  moves: [move({ returnable: 2 })],
  more_moves: false,
  gold_moves: [],
  more_gold: false,
  ...extra,
})

describe('the stash as a Player sees it', () => {
  it('is theirs, with no value, no account and nothing to give back', () => {
    const seen = asPlayer(stash(), id(21))
    expect(seen).toMatchObject({ dm: false, me: { name: 'Ilse', here: true } })
    expect(seen.people).toEqual([
      { character_id: id(11), name: 'Ilse', class_key: 'wizard', here: true, me: true },
      { character_id: id(12), name: 'Sael', class_key: null, here: false, me: false },
    ])
    expect(seen.lots[0]!.definition.value_gp).toBeNull()
    expect(seen.moves[0]).toMatchObject({ who: { me: true }, returnable: 0 })
  })
  it('has nobody of theirs without a character', () => {
    expect(asPlayer(stash(), id(99)).me).toBeNull()
    expect(asPlayer(stash(), null).me).toBeNull()
  })
})

describe('what the server answers', () => {
  it('leaves out a kind of movement of a later version and keeps the rest', () => {
    const answer = stash({ moves: [move(), { ...move(), kind: 'blessed' } as never] })
    expect(stashSchema.parse(answer).moves).toHaveLength(1)
  })
  it.each([
    ['Item unavailable', 'gone'],
    ['Item equipped', 'gone'],
    ['Insufficient quantity', 'less'],
    ['Insufficient gold', 'gold'],
    ['Stale revision', 'stale'],
    ['Stash full', 'full'],
    ['Character unavailable', 'character'],
    ['Nothing to return', 'nothing'],
    ['Forbidden', 'forbidden'],
    ['TypeError: Failed to fetch', 'unavailable'],
  ])('%s is %s', (message, reason) => expect(stashError(message)).toBe(reason))
})
