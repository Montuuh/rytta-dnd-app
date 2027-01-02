import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { NewsRow, NewsStashThing } from '../../src/shared/api/news-functions.ts'
import {
  json,
  openStash,
  priv,
  schemas,
  sqlOf,
  type Row,
  type Schema,
  type StashDb,
} from './stash-fixture.ts'

// RYT-265: what the table hears of the stash, and what waits for whoever has not come. The list, the bell,
// the dots, the card and the phone must say the same at every moment.
const migration = '20270302140000_stash_news_and_economy.sql'
// The web's own reader, by a computed path: src/ is typed by another project.
const newsModule = '../../src/features/news/domain/news'
const { parseNewsPage } = (await import(/* @vite-ignore */ newsModule)) as {
  parseNewsPage: (raw: unknown) => { rows: { kind: string }[]; dropped: number }
}
let db: StashDb
beforeAll(async () => {
  db = await openStash()
  await db.open()
  // Open for long, so that what these tests make old is hidden by its age and not by the gate.
  for (const s of schemas)
    await db.system(`update ${priv(s)}.news_settings set visible_from = now() - interval '1 year'`)
}, 300_000)
afterAll(() => db.db.close())

type Items = { items?: Row[]; more?: number; gold?: Row; movement?: string; delta?: number }
type News = Omit<NewsRow, 'payload' | 'subject'> & {
  payload: Items
  subject: { title: string | null; picture_path: string | null; things?: NewsStashThing[] } | null
}
type Page = { rows: News[]; next_before: string | null }
type Summary = {
  campaign_id: string
  unseen: number
  modules: string[]
  cards: number
  latest_at: string | null
}
const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown
const none = { unseen: 0, modules: [], cards: 0, latest_at: null }

const page = async (s: Schema, c: string, who: string, before: string | null = null, rows = 50) => {
  await db.asUser(who)
  return db.scalar<Page>(`select ${s}.list_my_news($1,$2,$3) result`, [c, before, rows])
}
const list = async (s: Schema, c: string, who: string) => (await page(s, c, who)).rows
const bell = async (s: Schema, c: string, who: string) => {
  await db.asUser(who)
  const { campaign_id, ...counts } = (await db.scalar<Summary>(
    `select to_jsonb(x) result from ${s}.news_summary($1) x`,
    [c],
  )) as Summary
  expect(campaign_id).toBe(c)
  return counts
}
/** Opening and closing the tray, up to this moment. */
const openTray = async (s: Schema, c: string, who: string) => {
  await db.asUser(who)
  return db.scalar<number>(`select ${s}.mark_news_seen($1, clock_timestamp()) result`, [c])
}
const visit = async (s: Schema, c: string, who: string) => {
  await db.asUser(who)
  await db.db.query(`select ${s}.mark_news_module_seen($1, 'inventory')`, [c])
}
const closeCard = async (s: Schema, c: string, who: string, ids: string[]) => {
  await db.asUser(who)
  await db.db.query(`select ${s}.mark_news_card_shown($1, $2)`, [c, ids])
}
const signals = (s: Schema, c: string, who: string) =>
  db.value<number>(
    `select count(*)::int result from ${s}.news_signals where campaign_id = $1 and user_id = $2`,
    [c, who],
  )
/** Everything the tray says for somebody, in one look. */
const all = async (s: Schema, c: string, who: string) => ({
  rows: (await list(s, c, who)).length,
  ...(await bell(s, c, who)),
})
const nothing = { rows: 0, ...none }

async function scene(s: Schema) {
  const t = await db.table(s)
  await db.asUser(t.dm)
  const potion = await db.define(s, t.c, { name: 'Potion', category: 'consumable' })
  const lamp = await db.define(s, t.c, { name: 'Lamp', value_gp: 12 })
  return {
    ...t,
    potion,
    lamp,
    Bruna: t.characters.Bruna!,
    Sael: t.characters.Sael!,
    Ilse: t.characters.Ilse!,
  }
}
type Scene = Awaited<ReturnType<typeof scene>>
const line = (where: Row, definition_id: string, quantity = 1, revision = 0) => ({
  ...where,
  definition_id,
  quantity,
  revision,
})
const give = async (s: Schema, t: Scene, who: string, item = t.potion, quantity = 1) => {
  await db.asUser(t.dm)
  await db.rpc.loot(s, t.c, [line({ character_id: who }, item, quantity)])
}
const finish = async (s: Schema, t: Scene) => {
  await db.asUser(t.dm)
  await db.db.query(`select ${s}.finish_game($1)`, [t.c])
}

describe.each(schemas)('%s: loot left in the stash', (s) => {
  it('is one row and one card for each Player, with what is needed to paint it', async () => {
    const t = await scene(s)
    await db.named(s, t.dm, `olga_${t.c.slice(0, 6)}`)
    const key = randomUUID()
    await db.asUser(t.dm)
    await db.rpc.loot(
      s,
      t.c,
      [line({ stash: true }, t.potion, 3), line({ stash: true }, t.lamp)],
      { stash: 120, reason: 'The salt gate' },
      null,
      key,
    )
    for (const who of [t.bruna, t.sael, t.ilse]) {
      const rows = await list(s, t.c, who)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        kind: 'stash_left',
        module: 'inventory',
        subject_id: null,
        character_id: null,
        character_name: null,
        actor_name: `olga_${t.c.slice(0, 6)}`,
        actor_role: 'dm',
        seen: false,
        card_pending: true,
        undone: false,
        away: false,
        payload: {
          items: [
            { event_id: uuid, item_id: uuid, definition_id: t.lamp, name: 'Lamp', quantity: 1 },
            { event_id: uuid, item_id: uuid, definition_id: t.potion, name: 'Potion', quantity: 3 },
          ],
          gold: { delta: 120, reason: 'The salt gate' },
        },
      })
      expect(rows[0]!.subject).toMatchObject({ title: 'Lamp', picture_path: null })
      expect(rows[0]!.subject!.things!.map((x) => [x.definition_id, x.name, x.category])).toEqual([
        [t.lamp, 'Lamp', 'gear'],
        [t.potion, 'Potion', 'consumable'],
      ])
      // Neither what it is worth nor whose account did it.
      expect(json(rows)).not.toMatch(/value_gp/)
      expect(json(rows)).not.toContain(t.dm)
      expect(await bell(s, t.c, who)).toMatchObject({
        unseen: 1,
        modules: ['inventory'],
        cards: 1,
      })
    }
    // Neither the DM nor an outsider.
    expect(await list(s, t.c, t.dm)).toEqual([])
    await db.asUser(t.outsider)
    await expect(db.scalar(`select ${s}.list_my_news($1) result`, [t.c])).rejects.toThrow(
      'Forbidden',
    )
    // The same request again writes nothing, and closing the card ends it.
    await db.asUser(t.dm)
    await db.rpc.loot(
      s,
      t.c,
      [line({ stash: true }, t.potion, 3), line({ stash: true }, t.lamp)],
      { stash: 120, reason: 'The salt gate' },
      null,
      key,
    )
    const [row] = await list(s, t.c, t.bruna)
    await closeCard(s, t.c, t.bruna, [row!.id])
    expect(await bell(s, t.c, t.bruna)).toMatchObject({ unseen: 0, cards: 0 })
    expect((await list(s, t.c, t.bruna))[0]).toMatchObject({ seen: true, card_pending: false })
    // Another batch is another row.
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { stash: 5 })
    const [last] = await list(s, t.c, t.bruna)
    expect(last).toMatchObject({ payload: { gold: { delta: 5 } }, card_pending: true })
    expect(last!.payload.items).toBeUndefined()
    expect(last!.subject).toEqual({ title: null, picture_path: null, things: [] })
  })

  it('lists twenty things and counts the rest, and paints a merged one with the picture that stays', async () => {
    const t = await scene(s)
    await db.asUser(t.dm)
    const many: string[] = []
    for (let i = 0; i < 22; i++)
      many.push(await db.define(s, t.c, { name: `Thing ${String(i).padStart(2, '0')}` }))
    await db.asUser(t.dm)
    await db.rpc.loot(
      s,
      t.c,
      many.map((id) => line({ stash: true }, id)),
    )
    const [row] = await list(s, t.c, t.sael)
    expect(row!.payload.items).toHaveLength(20)
    expect(row!.payload.more).toBe(2)
    expect(row!.subject!.things).toHaveLength(3)
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.merge_item_definitions($1,$2,$3,0,0,$4)`, [
      t.c,
      many[0],
      many[5],
      randomUUID(),
    ])
    expect((await list(s, t.c, t.sael))[0]!.subject!.things![0]).toMatchObject({
      definition_id: many[5],
      name: 'Thing 05',
    })
  })

  it('goes with the module, and never to who has not come', async () => {
    const t = await scene(s)
    await db.absent(s, t, t.Ilse, true)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.potion)])
    expect(await list(s, t.c, t.bruna)).toHaveLength(1)
    expect(await all(s, t.c, t.ilse)).toEqual(nothing)
    await db.absent(s, t, t.Ilse, false)
    expect(await all(s, t.c, t.ilse)).toEqual(nothing)
    await db.modules(s, t.c, t.dm, ['party'])
    expect(await all(s, t.c, t.bruna)).toEqual(nothing)
  })

  it('is not written for what the group itself does', async () => {
    const t = await scene(s)
    await give(s, t, t.Bruna, t.potion, 3)
    const [stack] = await db.satchel(s, t.Bruna)
    const before = await db.value<number>(
      `select count(*)::int result from ${priv(s)}.player_news where campaign_id = $1`,
      [t.c],
    )
    await db.asUser(t.bruna)
    const left = await db.rpc.leave(s, t.c, t.Bruna, [{ item_id: stack!.id, quantity: 2 }])
    const lot = left.stash.lots[0]!.id
    await db.asUser(t.ilse)
    const took = await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lot, quantity: 1 }])
    await db.rpc.giveBack(s, t.c, took.group_id, t.Ilse)
    expect(
      await db.value(
        `select count(*)::int result from ${priv(s)}.player_news where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(before)
    // What the DM takes out for somebody is given to them; a part of the gold is told to who gets it.
    await db.asUser(t.dm)
    await db.rpc.take(s, t.c, t.Sael, [{ lot_id: lot, quantity: 1 }])
    expect((await list(s, t.c, t.sael))[0]).toMatchObject({
      kind: 'item_received',
      character_id: t.Sael,
      card_pending: true,
    })
    await db.asUser(t.dm)
    await db.rpc.gold(s, t.c, null, 146)
    await db.asUser(t.bruna)
    await db.rpc.share(s, t.c, [t.Bruna, t.Sael, t.Ilse], 146)
    expect((await list(s, t.c, t.ilse))[0]).toMatchObject({
      kind: 'gold_changed',
      payload: { delta: 48, balance_after: 48, movement: 'stash_share' },
    })
    expect((await list(s, t.c, t.bruna)).map((r) => r.kind)).toEqual(['item_received'])
  })

  it('leaves the web of before standing: a page still parses, and what it knows is as it was', async () => {
    const t = await scene(s)
    await give(s, t, t.Bruna)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.lamp)], { stash: 3 })
    await db.rpc.gold(s, t.c, null, 30)
    await db.asUser(t.sael)
    await db.rpc.share(s, t.c, [t.Bruna, t.Sael, t.Ilse], 33)
    const raw = await page(s, t.c, t.bruna)
    expect(raw.rows.map((r) => r.kind)).toEqual(['gold_changed', 'stash_left', 'item_received'])
    const parsed = parseNewsPage(raw)
    expect(parsed.rows.filter((r) => r.kind !== 'stash_left').map((r) => r.kind)).toEqual([
      'gold_changed',
      'item_received',
    ])
    expect(parsed.dropped).toBeLessThanOrEqual(1)
  })
})

describe.each(schemas)('%s: what waits for whoever has not come', (s) => {
  it('is nowhere while away, also after opening the tray, and arrives whole when back by hand', async () => {
    const t = await scene(s)
    await db.phone(s, t.ilse)
    // News from before the absence stay as they were.
    await give(s, t, t.Ilse, t.lamp)
    await db.sent(s, t.c)
    await openTray(s, t.c, t.ilse)
    await visit(s, t.c, t.ilse)
    await db.absent(s, t, t.Ilse, true)
    const before = await all(s, t.c, t.ilse)
    expect(before).toMatchObject({ rows: 1, unseen: 0, modules: [], cards: 0 })
    const notices = (await db.notices(s, t.c)).length

    // Three ways of giving: a batch, the DM taking from the stash, gold.
    await give(s, t, t.Ilse, t.potion, 2)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.lamp)])
    const lot = (await db.rpc.get(s, t.c)).lots[0]!.id
    await db.rpc.take(s, t.c, t.Ilse, [{ lot_id: lot, quantity: 1 }])
    await db.award(s, t, t.Ilse, 7)
    expect(await all(s, t.c, t.ilse)).toEqual(before)
    expect(await db.notices(s, t.c)).toHaveLength(notices)
    expect((await db.satchel(s, t.Ilse)).map((i) => i.quantity)).toEqual([2, 2])

    // Opening the tray and Inventario while away marks nothing of what waits, and says nothing of it.
    expect(await openTray(s, t.c, t.ilse)).toBe(0)
    await visit(s, t.c, t.ilse)
    const waiting = await db.system<{ id: string; seen_at: string | null; created: string }>(
      `select id, seen_at, to_jsonb(created_at) #>> '{}' created from ${priv(s)}.player_news
        where user_id = $1 and held order by created_at`,
      [t.ilse],
    )
    expect(waiting.map((r) => r.seen_at)).toEqual([null, null, null])
    await closeCard(
      s,
      t.c,
      t.ilse,
      waiting.map((r) => r.id),
    )

    const told = await signals(s, t.c, t.ilse)
    await db.absent(s, t, t.Ilse, false)
    expect(await signals(s, t.c, t.ilse)).toBe(told + 1)
    const rows = await list(s, t.c, t.ilse)
    expect(rows.map((r) => [r.kind, r.away, r.seen, r.card_pending])).toEqual([
      ['gold_changed', true, false, false],
      ['item_received', true, false, true],
      ['item_received', true, false, true],
      ['item_received', false, true, false],
    ])
    // The day it was given, and arrived now.
    expect(rows.slice(0, 3).map((r) => r.created_at)).toEqual(
      waiting.map((r) => r.created).reverse(),
    )
    expect(rows[2]!.updated_at > rows[0]!.created_at).toBe(true)
    const counts = await bell(s, t.c, t.ilse)
    expect(counts).toMatchObject({ unseen: 3, modules: ['inventory'], cards: 2 })
    expect(counts.latest_at).toBe(rows[0]!.updated_at)
    // The card and the bell tell it: the phone does not ring for what is days old.
    expect(await db.notices(s, t.c)).toHaveLength(notices)

    // Once read it is read, also if they miss another game.
    expect(await openTray(s, t.c, t.ilse)).toBe(3)
    await db.absent(s, t, t.Ilse, true)
    expect(await all(s, t.c, t.ilse)).toMatchObject({ rows: 4, unseen: 0, cards: 0 })
    const settled = await list(s, t.c, t.ilse)
    await db.absent(s, t, t.Ilse, false)
    expect(await list(s, t.c, t.ilse)).toEqual(settled)
  })

  it('arrives when the game ends, for each their own, page by page in order', async () => {
    const t = await scene(s)
    await db.absent(s, t, t.Ilse, true)
    await db.absent(s, t, t.Sael, true)
    for (let i = 1; i <= 5; i++) await give(s, t, t.Ilse, t.potion, i)
    await give(s, t, t.Sael, t.lamp)
    await give(s, t, t.Bruna, t.lamp)
    await finish(s, t)
    const first = await page(s, t.c, t.ilse, null, 2)
    const second = await page(s, t.c, t.ilse, first.next_before, 2)
    const third = await page(s, t.c, t.ilse, second.next_before, 2)
    expect(
      [first, second, third].map((p) => p.rows.map((r) => r.payload.items![0]!.quantity)),
    ).toEqual([[5, 4], [3, 2], [1]])
    expect(third.next_before).toBeNull()
    expect(await all(s, t.c, t.sael)).toMatchObject({ rows: 1, unseen: 1, cards: 1 })
    expect((await list(s, t.c, t.sael))[0]!.away).toBe(true)
    expect((await list(s, t.c, t.bruna))[0]!.away).toBe(false)
    // What comes afterwards is news of today.
    await give(s, t, t.Ilse, t.lamp)
    expect((await list(s, t.c, t.ilse))[0]!.away).toBe(false)
  })

  it('stays struck when the DM took it back meanwhile', async () => {
    const t = await scene(s)
    await db.absent(s, t, t.Ilse, true)
    const key = randomUUID()
    await db.gold(s, t.c, t.dm, [[t.Ilse, 9]], key)
    await db.asUser(t.dm)
    await db.db.query(`select ${s}.undo_gold($1,$2,$3)`, [t.c, key, randomUUID()])
    expect(await all(s, t.c, t.ilse)).toEqual(nothing)
    await db.absent(s, t, t.Ilse, false)
    expect(await all(s, t.c, t.ilse)).toMatchObject({ rows: 1, unseen: 0, modules: [], cards: 0 })
  })

  it('never shows to who never comes back, nor to who gets the character next', async () => {
    const t = await scene(s)
    await db.phone(s, t.ilse)
    await db.absent(s, t, t.Ilse, true)
    await give(s, t, t.Ilse)
    const age = (days: number) =>
      db.system(
        `update ${priv(s)}.player_news set created_at = now() - make_interval(days => $2),
            updated_at = now() - make_interval(days => $2) where user_id = $1`,
        [t.ilse, days],
      )
    // Back on the 29th day it is still told; on the 31st the thing is there and the news is not.
    await age(31)
    await db.absent(s, t, t.Ilse, false)
    expect(await all(s, t.c, t.ilse)).toEqual(nothing)
    expect(await db.satchel(s, t.Ilse)).toHaveLength(1)
    await db.absent(s, t, t.Ilse, true)
    await give(s, t, t.Ilse)
    await db.system(`update ${priv(s)}.player_news set created_at = now() - interval '29 days'
      where user_id = '${t.ilse}' and back_at is null`)
    await db.absent(s, t, t.Ilse, false)
    expect(await all(s, t.c, t.ilse)).toMatchObject({ rows: 1, unseen: 1, cards: 1 })

    // Whoever leaves while away: retention takes it, and the next Player of that character reads nothing.
    await db.absent(s, t, t.Ilse, true)
    await give(s, t, t.Ilse, t.lamp)
    await db.asUser(t.ilse)
    await db.db.query(`select ${s}.change_campaign_member($1,$2,null)`, [t.c, t.ilse])
    await db.asUser(t.ilse)
    await expect(db.scalar(`select ${s}.list_my_news($1) result`, [t.c])).rejects.toThrow(
      'Forbidden',
    )
    const told = await signals(s, t.c, t.ilse)
    await db.system(
      `insert into ${s}.campaign_members(campaign_id, user_id, role) values ($1,$2,'player')`,
      [t.c, t.outsider],
    )
    await db.system(`update ${s}.characters set user_id = $2 where id = $1`, [t.Ilse, t.outsider])
    await db.absent(s, t, t.Ilse, false)
    expect(await all(s, t.c, t.outsider)).toEqual(nothing)
    expect(await signals(s, t.c, t.ilse)).toBe(told)
    await age(32)
    await db.system(`select ${priv(s)}.prune_stale_rows()`)
    expect(
      await db.value(`select count(*)::int result from ${priv(s)}.player_news where user_id = $1`, [
        t.ilse,
      ]),
    ).toBe(0)
    expect((await db.notices(s, t.c)).filter((x) => x.user_id === t.ilse)).toEqual([])
  })

  it('a row written while they were coming back is not lost', async () => {
    const t = await scene(s)
    await db.absent(s, t, t.Ilse, true)
    await give(s, t, t.Ilse)
    await db.absent(s, t, t.Ilse, false)
    await db.system(`update ${priv(s)}.player_news set back_at = null where user_id = $1`, [t.ilse])
    expect(await all(s, t.c, t.ilse)).toMatchObject({ rows: 1, unseen: 1, cards: 1 })
    expect(await openTray(s, t.c, t.ilse)).toBe(1)
  })
})

describe.each(schemas)('%s: the phone', (s) => {
  const facts = async (t: Scene) => (await db.sent(s, t.c)).map((x) => x.facts)

  it('says there is loot in the stash, once, to whoever has the switch on and has come', async () => {
    const t = await scene(s)
    await db.phone(s, t.dm)
    await db.phone(s, t.bruna)
    await db.phone(s, t.sael, { gift: false, turn: true })
    await db.phone(s, t.ilse)
    await db.absent(s, t, t.Ilse, true)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [line({ stash: true }, t.potion), line({ stash: true }, t.lamp)], {
      stash: 4,
    })
    const waiting = await db.notices(s, t.c)
    expect(waiting.map((x) => [x.kind, x.user_id])).toEqual([['gift', t.bruna]])
    expect(json(waiting)).not.toMatch(/Potion|Lamp/)
    expect(await facts(t)).toEqual([{ kind: 'gift', character_id: null, stash: true }])
  })

  it('in a batch with something of yours, yours is told, in one notice', async () => {
    const t = await scene(s)
    await db.phone(s, t.bruna)
    await db.phone(s, t.sael)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [
      line({ stash: true }, t.potion),
      line({ character_id: t.Bruna }, t.lamp),
    ])
    const sent = await db.sent(s, t.c)
    expect(sent.map((x) => json(x.facts)).sort()).toEqual(
      [
        json({ kind: 'gift', stash: true, character_id: null }),
        json({ kind: 'gift', character_id: t.Bruna }),
      ].sort(),
    )
  })

  it('is dropped when the inventory is closed before it leaves', async () => {
    const t = await scene(s)
    await db.phone(s, t.bruna)
    await db.asUser(t.dm)
    await db.rpc.loot(s, t.c, [], { stash: 1 })
    await db.modules(s, t.c, t.dm, ['party'])
    expect(await facts(t)).toEqual([])
    expect((await db.notices(s, t.c))[0]).toMatchObject({ reason: 'stale' })
  })
})

describe('the file', () => {
  it('gives no client a new function, and refuses a payload it does not know', async () => {
    for (const s of schemas) {
      const open = await db.system(
        `select p.proname from pg_proc p where p.pronamespace = '${priv(s)}'::regnamespace
            and p.proname in ('news_waits','news_hold','news_back','push_stash','economy_stash','news_view','news_module')
            and (has_function_privilege('authenticated', p.oid, 'execute')
              or has_function_privilege('anon', p.oid, 'execute') or not p.proconfig @> array['search_path=""'])`,
      )
      expect(open).toEqual([])
      const ok = (payload: Row) =>
        db.value<boolean>(`select ${priv(s)}.news_payload_ok('stash_left', $1) result`, [
          json(payload),
        ])
      expect(await ok({ gold: { delta: 4 } })).toBe(true)
      for (const bad of [{ value_gp: 3 }, { items: [{ name: 'x' }] }, { more_undone: 1 }])
        expect(await ok(bad)).toBe(false)
    }
  })

  it('runs twice and changes nothing, and stops when a function it patches is not the one it knows', async () => {
    // Not news_view, which this file writes whole and RYT-293 has added a kind to since.
    const bodies = () =>
      db.value(
        `select string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text) result from pg_proc p
          where p.proname in ('news_payload_ok','news_summary','mark_news_seen','mark_news_card_shown','push_facts',
            'push_from_news','get_economy_snapshot')`,
      )
    const before = await bodies()
    await db.asSystem()
    await db.db.exec(sqlOf(migration))
    expect(await bodies()).toBe(before)
    for (const s of schemas) {
      const def = await db.value(
        `select pg_get_functiondef('${priv(s)}.push_from_news()'::regprocedure) result`,
      )
      await db.system(
        def.replaceAll('push_stash(', 'push_other(').replaceAll('push_gift(', 'push_present('),
      )
      await expect(db.db.exec(sqlOf(migration))).rejects.toThrow('push_from_news() changed')
      await db.db.exec('rollback').catch(() => {})
      await db.system(def)
    }
    expect(await bodies()).toBe(before)
  })

  it('survives a refresh of PRE: what waits is copied waiting, and comes back there alone', async () => {
    const t = await scene('public')
    await db.absent('public', t, t.Ilse, true)
    await give('public', t, t.Ilse)
    await db.asSystem()
    await db.db.exec('begin isolation level repeatable read')
    await db.db.query('select pre_admin.refresh(true,false)')
    await db.db.exec('commit')
    const waiting = (s: Schema) =>
      db.system(
        `select held, back_at is null waits from ${priv(s)}.player_news where user_id = $1`,
        [t.ilse],
      )
    expect(await waiting('pre')).toEqual([{ held: true, waits: true }])
    await db.absent('pre', t, t.Ilse, false)
    expect(await waiting('pre')).toEqual([{ held: true, waits: false }])
    expect(await waiting('public')).toEqual([{ held: true, waits: true }])
    const own = await db.system<{ def: string }>(
      `select pg_get_functiondef(p.oid) def from pg_proc p where p.pronamespace in
          ('pre'::regnamespace, 'pre_private'::regnamespace)
          and p.prosrc ~ '(stash|news_waits|back_at)'
        union all select pg_get_triggerdef(g.oid) from pg_trigger g join pg_class r on r.oid = g.tgrelid
          where r.relnamespace in ('pre'::regnamespace, 'pre_private'::regnamespace)
            and g.tgname in ('hold_news', 'bring_news_back')`,
    )
    expect(own.length).toBeGreaterThan(20)
    for (const { def } of own) expect(def).not.toMatch(/\bpublic\.|\bprivate\./)
  })
})
